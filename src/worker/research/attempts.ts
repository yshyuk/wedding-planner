// 조사 요청과 시도. 상태 규칙은 설계서 §6.3 "상태 표시와 끊긴 조사의 복구", §7 "동작".
//
// - 요청 상태(status)는 queued → running → done / failed 만 저장한다. 끊김(interrupted)은 저장하지 않고
//   조회할 때 현재 시도의 만료 시각으로 판정한다(viewStatus). 주기 작업이 없어도 화면을 열면 보인다.
// - 조사 프로그램이 요청을 가져갈 때마다 시도를 하나 만든다. 결과·실패는 그 시도가 요청의 현재 시도이고
//   만료 전일 때만 받는다. 상태를 바꾸는 UPDATE 에 같은 조건을 걸어, 같은 시도로 두 번 올려도 한 번만 받는다.
// - 끊긴 요청은 저절로 다시 내주지 않는다(구독 한도를 사용자 모르게 쓰지 않기 위해). 사용자가 다시 요청한다.
// - 요청 상태·시도 결과의 변화는 사용자 편집이 아니라 이력을 남기지 않는다. 요청 만들기와 다시 요청만 남긴다.
import { and, asc, desc, eq, exists, gt, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { researchInputSchema, validateResult, type FailReason, type ResearchInput, type ResearchResult } from '../../shared/research/schema.ts';
import { failDetail, safeFailDetail } from '../../shared/research/failDetail.ts';
import { changeLogInsert } from '../audit';
import type { DB } from '../db/client';
import { researchAttempts, researcherState, researchRequests } from '../db/schema';
import { ingestStatements } from './ingest';
import type { UserId } from '../types';

export const ATTEMPT_TTL_MS = 20 * 60_000; // 조사 시간 제한 15분 + 여유 5분
export const RESEARCHER_STALE_MS = 10 * 60_000;
export const MAX_AUTO_ATTEMPTS = 2;
export const FAIL_DETAIL_MAX = 2000;

export const FAIL_REASONS = [
  'timeout',
  'invalid_format',
  'no_candidates',
  'login_expired',
  'rate_limited',
  'cli_missing',
  'cli_error',
] as const satisfies readonly FailReason[];
// FailReason 에 값이 늘면 여기서 타입 오류가 난다
const _allFailReasons: Exclude<FailReason, (typeof FAIL_REASONS)[number]> extends never ? true : never = true;
void _allFailReasons;

export type ViewStatus = 'queued' | 'running' | 'done' | 'failed' | 'interrupted';
type StoredStatus = (typeof researchRequests.$inferSelect)['status'];
type RequestRow = typeof researchRequests.$inferSelect;
type AttemptRow = typeof researchAttempts.$inferSelect;

const RESEARCHER_STATE_ID = 1;

// 만료 시각이 지나도록 끝나지 않은 "조사 중"은 끊김이다. 만료 시각 그 순간부터 끊김(결과는 now < expiresAt 일 때만 받는다).
export function viewStatus(req: { status: StoredStatus }, attempt: { expiresAt: number } | null, now: number): ViewStatus {
  if (req.status === 'running' && (attempt === null || now >= attempt.expiresAt)) return 'interrupted';
  return req.status;
}

function isUniqueViolation(e: unknown): boolean {
  for (let cur: unknown = e; cur instanceof Error; cur = cur.cause) {
    if (cur.message.includes('UNIQUE constraint failed')) return true;
  }
  return false;
}

// ── 사용자 쪽 ────────────────────────────────────────────────

// 진행 중 요청(끊긴 것 포함)이 이미 있으면 부분 고유 색인이 막는다. 동시에 눌러도 하나만 들어간다.
export async function createRequest(
  db: DB,
  a: { input: ResearchInput; memo: string; userId: UserId; now: number },
): Promise<{ ok: true; id: string } | { ok: false; error: 'active_request_exists' }> {
  const id = crypto.randomUUID();
  try {
    await db.batch([
      db.insert(researchRequests).values({
        id,
        stage: a.input.stage,
        inputJson: JSON.stringify(a.input),
        memo: a.memo,
        status: 'queued',
        requestedBy: a.userId,
        requestedAt: a.now,
        updatedAt: a.now,
      }),
      changeLogInsert(db, { entity: 'research_request', entityId: id, action: 'create', userId: a.userId, before: null, at: a.now }),
    ]);
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, error: 'active_request_exists' };
    // drizzle 의 오류 글에는 바인딩 값(요청 메모)이 들어 있다. 로그에 메모가 남지 않게 D1 의 원인만 넘긴다.
    throw new Error('research request insert failed', { cause: e instanceof Error ? e.cause : undefined });
  }
  return { ok: true, id };
}

// 실패했거나 끊긴 요청을 대기 중으로 되돌린다. 끝나지 않은 현재 시도는 'expired' 로 닫는다.
export async function retryRequest(
  db: DB,
  requestId: string,
  userId: UserId,
  now: number,
): Promise<{ ok: true } | { ok: false; error: 'not_retryable' }> {
  const [req] = await db.select().from(researchRequests).where(eq(researchRequests.id, requestId));
  if (!req) return { ok: false, error: 'not_retryable' };
  const attempt = await currentAttempt(db, req);
  const view = viewStatus(req, attempt, now);
  if (view !== 'failed' && view !== 'interrupted') return { ok: false, error: 'not_retryable' };

  const before = {
    status: view,
    currentAttemptId: req.currentAttemptId,
    autoAttempts: req.autoAttempts,
    failReason: req.failReason,
    failDetail: req.failDetail,
    requestedBy: req.requestedBy,
  };
  // 읽은 뒤 상태가 바뀌었으면(다른 사람이 먼저 다시 요청 등) 바꾸지 않는다
  const unchanged = and(
    eq(researchRequests.id, requestId),
    eq(researchRequests.status, req.status),
    req.currentAttemptId === null ? isNull(researchRequests.currentAttemptId) : eq(researchRequests.currentAttemptId, req.currentAttemptId),
  );
  const requeue = db
    .update(researchRequests)
    .set({ status: 'queued', currentAttemptId: null, autoAttempts: 0, failReason: null, failDetail: '', requestedBy: userId, updatedAt: now })
    .where(unchanged)
    .returning({ id: researchRequests.id });
  const log = changeLogInsert(db, { entity: 'research_request', entityId: requestId, action: 'update', userId, before, at: now });
  try {
    const [updated] =
      req.currentAttemptId === null
        ? await db.batch([requeue, log])
        : await db.batch([
            requeue,
            db
              .update(researchAttempts)
              .set({ outcome: 'expired', endedAt: now })
              .where(and(eq(researchAttempts.id, req.currentAttemptId), isNull(researchAttempts.outcome))),
            log,
          ]);
    if (updated.length === 0) return { ok: false, error: 'not_retryable' };
  } catch (e) {
    // 그 사이 같은 단계에 새 요청이 들어와 있으면 되돌릴 수 없다
    if (isUniqueViolation(e)) return { ok: false, error: 'not_retryable' };
    throw e;
  }
  return { ok: true };
}

export type RequestView = {
  id: string;
  status: ViewStatus;
  failReason: FailReason | null;
  failDetail: string;
  input: ResearchInput;
  memo: string;
  requestedBy: UserId;
  requestedAt: number;
  researcherLastSeenAt: number | null;
  researcherStale: boolean;
};

// 그 단계의 가장 최근 요청(없으면 null)
export async function latestRequestView(db: DB, stage: ResearchInput['stage'], now: number): Promise<RequestView | null> {
  const [req] = await db
    .select()
    .from(researchRequests)
    .where(eq(researchRequests.stage, stage))
    .orderBy(desc(researchRequests.requestedAt), desc(sql`rowid`))
    .limit(1);
  if (!req) return null;
  const [attempt, lastSeenAt] = await Promise.all([currentAttempt(db, req), researcherLastSeenAt(db)]);
  const status = viewStatus(req, attempt, now);
  return {
    id: req.id,
    status,
    failReason: req.failReason as FailReason | null,
    failDetail: req.failDetail,
    input: JSON.parse(req.inputJson) as ResearchInput,
    memo: req.memo,
    requestedBy: req.requestedBy,
    requestedAt: req.requestedAt,
    researcherLastSeenAt: lastSeenAt,
    researcherStale: status === 'queued' && (lastSeenAt === null || now - lastSeenAt > RESEARCHER_STALE_MS),
  };
}

async function currentAttempt(db: DB, req: RequestRow): Promise<AttemptRow | null> {
  if (req.currentAttemptId === null) return null;
  const [row] = await db.select().from(researchAttempts).where(eq(researchAttempts.id, req.currentAttemptId));
  return row ?? null;
}

async function researcherLastSeenAt(db: DB): Promise<number | null> {
  const [row] = await db.select().from(researcherState).where(eq(researcherState.id, RESEARCHER_STATE_ID));
  return row?.lastSeenAt ?? null;
}

// ── 조사 프로그램 쪽 ─────────────────────────────────────────

// 대기 중인 가장 오래된 요청에 시도를 만들어 내준다. 부를 때마다 조사 담당 컴퓨터의 마지막 확인 시각을 남긴다.
// 두 번 동시에 불러도 "status = 'queued' 일 때만" 조건이 한쪽만 통과시킨다(진 쪽은 null).
export async function claimNext(db: DB, now: number): Promise<{ attemptId: string; expiresAt: number; input: ResearchInput } | null> {
  await db
    .insert(researcherState)
    .values({ id: RESEARCHER_STATE_ID, lastSeenAt: now })
    .onConflictDoUpdate({ target: researcherState.id, set: { lastSeenAt: now } });

  const [next] = await db
    .select({ id: researchRequests.id, inputJson: researchRequests.inputJson })
    .from(researchRequests)
    .where(eq(researchRequests.status, 'queued'))
    .orderBy(asc(researchRequests.requestedAt), asc(sql`rowid`))
    .limit(1);
  if (!next) return null;

  const attemptId = crypto.randomUUID();
  const expiresAt = now + ATTEMPT_TTL_MS;
  const stillQueued = and(eq(researchRequests.id, next.id), eq(researchRequests.status, 'queued'));
  // 시도 넣기와 요청 바꾸기를 한 batch(한 트랜잭션)로: 같은 조건이라 둘 다 되거나 둘 다 안 된다
  const [, claimed] = await db.batch([
    db.insert(researchAttempts).select((qb) =>
      qb
        .select({
          id: sql<string>`${attemptId}`.as('id'),
          requestId: researchRequests.id,
          startedAt: sql<number>`${now}`.as('started_at'),
          expiresAt: sql<number>`${expiresAt}`.as('expires_at'),
          endedAt: sql<null>`null`.as('ended_at'),
          outcome: sql<null>`null`.as('outcome'),
          failReason: sql<null>`null`.as('fail_reason'),
          model: sql<null>`null`.as('model'),
        })
        .from(researchRequests)
        .where(stillQueued),
    ),
    db
      .update(researchRequests)
      .set({ status: 'running', currentAttemptId: attemptId, autoAttempts: sql`${researchRequests.autoAttempts} + 1`, updatedAt: now })
      .where(stillQueued)
      .returning({ id: researchRequests.id }),
  ]);
  if (claimed.length === 0) return null;
  // 일곱 키만 남도록 strict 스키마로 다시 읽는다
  return { attemptId, expiresAt, input: researchInputSchema.parse(JSON.parse(next.inputJson)) };
}

type Ctx = { attempt: AttemptRow; request: RequestRow };

async function loadAttempt(db: DB, attemptId: string): Promise<Ctx | null> {
  const [attempt] = await db.select().from(researchAttempts).where(eq(researchAttempts.id, attemptId));
  if (!attempt) return null;
  const [request] = await db.select().from(researchRequests).where(eq(researchRequests.id, attempt.requestId));
  if (!request) return null;
  return { attempt, request };
}

function isLive({ attempt, request }: Ctx, now: number): boolean {
  return request.status === 'running' && request.currentAttemptId === attempt.id && attempt.outcome === null && now < attempt.expiresAt;
}

// 늦게 온 결과: 시도에 "늦게 도착해 버림"만 남기고 요청은 건드리지 않는다.
// 끝나지 않았거나(null) 만료로 닫힌(expired) 시도에만 남긴다. done·failed·invalid_format 은 덮지 않는다.
async function discardLate(db: DB, attemptId: string, now: number): Promise<{ status: 'stale' }> {
  await db
    .update(researchAttempts)
    .set({ outcome: 'late_discarded', endedAt: sql`coalesce(${researchAttempts.endedAt}, ${now})` })
    .where(and(eq(researchAttempts.id, attemptId), or(isNull(researchAttempts.outcome), eq(researchAttempts.outcome, 'expired'))));
  return { status: 'stale' };
}

// 이 시도가 아직 살아 있는 현재 시도인지(요청 행에 거는 조건). 결과 저장 문장(ingest.ts)도 같은 조건을 쓴다.
function liveGuard(db: DB, { attempt, request }: Ctx, now: number): SQL {
  return and(
    eq(researchRequests.id, request.id),
    eq(researchRequests.status, 'running'),
    eq(researchRequests.currentAttemptId, attempt.id),
    exists(
      db
        .select({ one: sql`1` })
        .from(researchAttempts)
        .where(and(eq(researchAttempts.id, attempt.id), isNull(researchAttempts.outcome), gt(researchAttempts.expiresAt, now))),
    ),
  )!;
}

// 요청과 시도를 함께 닫는다. 요청 UPDATE 는 "이 시도가 아직 살아 있는 현재 시도일 때"만 바뀌고,
// 시도 UPDATE 는 같은 batch 안에서 요청이 방금 그 상태로 바뀌었을 때만 바뀐다. 진 쪽은 false.
// before 는 같은 조건(liveGuard)을 걸어 만든 문장들(결과 저장)이고, 요청 UPDATE 보다 앞에 둔다. batch 는 한 트랜잭션이고
// before 의 문장들은 요청·시도 행을 바꾸지 않으므로, 조건은 before 와 요청 UPDATE 에서 같은 값이다(둘 다 쓰거나 둘 다 안 쓴다).
// 시도 UPDATE 의 "요청이 방금 바뀌었나"(updatedAt = now) 판단도 before 가 요청 행을 쓰지 않으므로 그대로 맞다.
async function closeAttempt(
  db: DB,
  ctx: Ctx,
  now: number,
  req: Pick<RequestRow, 'status' | 'failReason' | 'failDetail'>,
  att: Pick<AttemptRow, 'outcome' | 'failReason' | 'model'>,
  before: (live: SQL) => BatchItem<'sqlite'>[] = () => [],
): Promise<boolean> {
  const { attempt, request } = ctx;
  const live = liveGuard(db, ctx, now);
  const requestNowClosed = exists(
    db
      .select({ one: sql`1` })
      .from(researchRequests)
      .where(and(eq(researchRequests.id, request.id), eq(researchRequests.status, req.status), eq(researchRequests.currentAttemptId, attempt.id), eq(researchRequests.updatedAt, now))),
  );
  const first = before(live);
  const statements: BatchItem<'sqlite'>[] = [
    ...first,
    db
      .update(researchRequests)
      .set({ ...req, updatedAt: now })
      .where(live)
      .returning({ id: researchRequests.id }),
    db
      .update(researchAttempts)
      .set({ ...att, endedAt: now })
      .where(and(eq(researchAttempts.id, attempt.id), isNull(researchAttempts.outcome), requestNowClosed)),
  ];
  const results = await db.batch(statements as unknown as readonly [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  const updated = results[first.length] as { id: string }[];
  return updated.length > 0;
}

async function closeFailed(
  db: DB,
  ctx: Ctx,
  now: number,
  f: { reason: FailReason; detail: string; model: string | null },
): Promise<{ status: 'recorded'; retry: boolean } | { status: 'stale' }> {
  // 형식 오류만 한 번 더 자동으로 돈다. 대기 중으로 되돌릴 때 currentAttemptId 는 남겨 두고 다음 claim 이 바꾼다.
  const retry = f.reason === 'invalid_format' && ctx.request.autoAttempts < MAX_AUTO_ATTEMPTS;
  const ok = await closeAttempt(
    db,
    ctx,
    now,
    retry
      ? { status: 'queued', failReason: null, failDetail: '' }
      : { status: 'failed', failReason: f.reason, failDetail: f.detail.slice(0, FAIL_DETAIL_MAX) },
    { outcome: f.reason === 'invalid_format' ? 'invalid_format' : 'failed', failReason: f.reason, model: f.model },
  );
  if (!ok) return discardLate(db, ctx.attempt.id, now);
  return { status: 'recorded', retry };
}

export async function completeAttempt(
  db: DB,
  attemptId: string,
  body: { result: unknown; model: string },
  now: number,
): Promise<
  | { status: 'accepted'; result: ResearchResult; requestId: string }
  | { status: 'stale' }
  | { status: 'invalid'; issues: string[]; retry: boolean }
  | { status: 'no_candidates' }
  | { status: 'not_found' }
> {
  const ctx = await loadAttempt(db, attemptId);
  if (!ctx) return { status: 'not_found' };
  if (!isLive(ctx, now)) return discardLate(db, attemptId, now);

  const checked = validateResult(body.result);
  if (!checked.ok) {
    const r = await closeFailed(db, ctx, now, { reason: 'invalid_format', detail: failDetail.invalid(checked.issues), model: body.model });
    return r.status === 'stale' ? r : { status: 'invalid', issues: checked.issues, retry: r.retry };
  }
  if (checked.result.candidates.length === 0) {
    const r = await closeFailed(db, ctx, now, { reason: 'no_candidates', detail: '', model: body.model });
    return r.status === 'stale' ? r : { status: 'no_candidates' };
  }

  // 결과 행·후보 갱신과 요청 done 을 한 batch 로. 늦게 왔거나 두 번째로 온 결과는 아무것도 남기지 않는다.
  const result = checked.result;
  const ok = await closeAttempt(
    db,
    ctx,
    now,
    { status: 'done', failReason: null, failDetail: '' },
    { outcome: 'done', failReason: null, model: body.model },
    (live) =>
      ingestStatements(db, { live, stage: ctx.request.stage, requestId: ctx.request.id, attemptId, raw: body.result, result, now }),
  );
  if (!ok) return discardLate(db, attemptId, now);
  return { status: 'accepted', result, requestId: ctx.request.id };
}

export async function failAttempt(
  db: DB,
  attemptId: string,
  body: { reason: FailReason; detail: string; model: string | null },
  now: number,
): Promise<{ status: 'recorded'; retry: boolean } | { status: 'stale' } | { status: 'not_found' }> {
  const ctx = await loadAttempt(db, attemptId);
  if (!ctx) return { status: 'not_found' };
  if (!isLive(ctx, now)) return discardLate(db, attemptId, now);
  // 조사 프로그램이 보낸 상세는 정해진 진단값 꼴일 때만 남긴다. CLI·모델이 쓴 글은 저장하지 않는다.
  return closeFailed(db, ctx, now, { ...body, detail: safeFailDetail(body.detail, body.reason) });
}
