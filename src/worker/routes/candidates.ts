// 후보 업체 API(관심 표시, 가격 확인 표시)와 후보 목록을 만드는 함수. 설계서 §6.3 "결과", "확인 필요와 총액 계산", "이후 동작".
// 총액은 저장하지 않고 읽을 때마다 priceCandidate() 로 계산한다. 표시는 항상 그 후보의 것만(candidate_id) 적용한다.
import { Hono } from 'hono';
import { and, asc, desc, eq, exists, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { applyMarks, markLabelOf, slotOf, type EffectiveItem, type PriceMark } from '../../shared/research/marks.ts';
import { reviewSearchUrl } from '../../shared/research/options.ts';
import { priceCandidate, type CandidatePricing } from '../../shared/research/pricing.ts';
import { researchResultSchema, type Candidate, type Grade, type Hall, type ResearchResult, type Stat } from '../../shared/research/schema.ts';
import { changeLogInsert, changeLogInsertWhere } from '../audit';
import { nowMs } from '../clock';
import { getDb, type DB } from '../db/client';
import { candidates, priceMarks, quotes, researchRequests, researchResults } from '../db/schema';
import type { AppEnv } from '../types';

const app = new Hono<AppEnv>();

export const MARK_NOTE_MAX = 1000;

export type Interest = 'none' | 'liked' | 'excluded';

export type CandidateView = {
  id: string;
  name: string;
  area: string;
  basics: string;
  halls: Hall[];
  items: EffectiveItem[];
  pricing: CandidatePricing;
  sources: string[];
  questions: string[];
  interest: Interest;
  lastResearchedAt: number;
  reviewSearchUrl: string;
  marks: PriceMark[];
  lastResultId: string; // 이 후보를 마지막으로 갱신한 결과. 확인 표시를 보낼 때 함께 보낸다
};

export type LatestResult = {
  resultId: string; // 후보의 lastResultId 와 다르면 그 후보는 이번 조사에 없던 곳
  summary: string;
  stats: Stat[];
  unreachableSources: string[];
  notVerified: string[];
  researchedAt: number;
  gradeCounts: Record<Grade, number>;
};

type CandidateRow = typeof candidates.$inferSelect;
type MarkRow = typeof priceMarks.$inferSelect;

const candidateSchema = researchResultSchema.shape.candidates.element;

// data_json 은 검사를 통과한 값만 들어가지만, 읽을 때도 형식을 확인한다. 못 읽으면 null(목록에서 빠진다).
export function readCandidate(row: CandidateRow): Candidate | null {
  try {
    const parsed = candidateSchema.safeParse(JSON.parse(row.dataJson));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function toMark(row: MarkRow): PriceMark {
  const { candidateId: _candidateId, ...mark } = row;
  return mark;
}

// 하객 수를 모르면 줄 계산을 하지 않는다. 등급·확인 필요 수·줄에 없는 필수 비용은 하객 수와 무관하므로 priceCandidate 의 값을 그대로 쓴다.
function pricingOf(c: Candidate, marks: PriceMark[], guestCount: number | null, researchedGuests: number | null): CandidatePricing {
  if (guestCount === null) {
    const { grade, needsCheckCount, requiredNotInTotal } = priceCandidate(c, marks, 1);
    return { lines: [], headline: { status: 'held' }, needsCheckCount, grade, requiredNotInTotal };
  }
  return priceCandidate(c, marks, guestCount, researchedGuests);
}

// 제외하지 않은 것 먼저, 최근 조사 먼저, 이름, id 순(항상 같은 순서).
function compareViews(a: CandidateView, b: CandidateView): number {
  const ex = Number(a.interest === 'excluded') - Number(b.interest === 'excluded');
  if (ex !== 0) return ex;
  if (a.lastResearchedAt !== b.lastResearchedAt) return b.lastResearchedAt - a.lastResearchedAt;
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export async function listCandidateViews(db: DB, stage: string, guestCount: number | null): Promise<CandidateView[]> {
  const rows = await db.select({
    row: candidates,
    researchedGuests: sql<number | null>`json_extract(${researchRequests.inputJson}, '$.guestCount')`,
  }).from(candidates)
    .leftJoin(researchResults, eq(candidates.lastResultId, researchResults.id))
    .leftJoin(researchRequests, eq(researchResults.requestId, researchRequests.id))
    .where(eq(candidates.stage, stage));
  if (rows.length === 0) return [];
  // 같은 시각의 표시는 넣은 순서(rowid)로. applyMarks 는 createdAt 이 같으면 배열 뒤의 것을 고른다.
  const markRows = await db
    .select()
    .from(priceMarks)
    .where(
      inArray(
        priceMarks.candidateId,
        db.select({ id: candidates.id }).from(candidates).where(eq(candidates.stage, stage)),
      ),
    )
    .orderBy(asc(priceMarks.createdAt), asc(sql`rowid`));
  const marksBy = new Map<string, PriceMark[]>();
  for (const m of markRows) {
    const list = marksBy.get(m.candidateId) ?? [];
    list.push(toMark(m));
    marksBy.set(m.candidateId, list);
  }

  const views: CandidateView[] = [];
  for (const { row, researchedGuests } of rows) {
    const c = readCandidate(row);
    if (!c) {
      console.error(`candidate ${row.id}: data_json unreadable, skipped`);
      continue;
    }
    const marks = marksBy.get(row.id) ?? [];
    views.push({
      id: row.id,
      name: c.name,
      area: c.area,
      basics: c.basics,
      halls: c.halls,
      items: applyMarks(c, marks),
      pricing: pricingOf(c, marks, guestCount, researchedGuests),
      sources: c.sources,
      questions: c.questions,
      interest: row.interest,
      lastResearchedAt: row.lastResearchedAt,
      reviewSearchUrl: reviewSearchUrl(c.name),
      marks,
      lastResultId: row.lastResultId,
    });
  }
  return views.sort(compareViews);
}

const storedRawSchema = researchResultSchema.pick({ unreachableSources: true, notVerified: true });
const storedStatsSchema = researchResultSchema.shape.stats;

type ResultRow = typeof researchResults.$inferSelect;

// raw_json·stats_json 도 검사를 통과한 값만 들어가지만, 읽을 때 형식을 확인한다. 못 읽으면 null.
function readStoredResult(row: ResultRow): (Pick<ResearchResult, 'unreachableSources' | 'notVerified'> & { stats: Stat[] }) | null {
  try {
    const raw = storedRawSchema.safeParse(JSON.parse(row.rawJson));
    const stats = storedStatsSchema.safeParse(JSON.parse(row.statsJson));
    if (!raw.success || !stats.success) return null;
    return { ...raw.data, stats: stats.data };
  } catch {
    return null;
  }
}

// 그 단계의 가장 최근 결과(없으면 null, 저장된 행을 읽을 수 없어도 null). 등급 수는 제외하지 않은 후보 기준.
export async function latestResult(db: DB, stage: string, views: CandidateView[]): Promise<LatestResult | null> {
  const [row] = await db
    .select()
    .from(researchResults)
    .where(eq(researchResults.stage, stage))
    .orderBy(desc(researchResults.createdAt), desc(sql`rowid`))
    .limit(1);
  if (!row) return null;
  const stored = readStoredResult(row);
  if (!stored) {
    console.error(`research result ${row.id}: raw_json/stats_json unreadable, latest omitted`);
    return null;
  }
  const gradeCounts: Record<Grade, number> = { original: 0, republished: 0, estimated: 0 };
  for (const v of views) if (v.interest !== 'excluded') gradeCounts[v.pricing.grade] += 1;
  return {
    resultId: row.id,
    summary: row.summary,
    stats: stored.stats,
    unreachableSources: stored.unreachableSources,
    notVerified: stored.notVerified,
    researchedAt: row.createdAt,
    gradeCounts,
  };
}

const interestBody = z.object({ interest: z.enum(['none', 'liked', 'excluded']) });

app.patch('/:id', async (c) => {
  const id = c.req.param('id');
  const parsed = interestBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request', issues: parsed.error.issues }, 400);

  const db = getDb(c.env.DB);
  const user = c.get('user');
  const now = nowMs();
  const [row] = await db.select().from(candidates).where(eq(candidates.id, id));
  if (!row) return c.json({ error: 'Not Found' }, 404);
  const before = { interest: row.interest, updatedBy: row.updatedBy, updatedAt: row.updatedAt };
  const [[updated]] = await db.batch([
    db
      .update(candidates)
      .set({ interest: parsed.data.interest, updatedBy: user, updatedAt: now })
      .where(eq(candidates.id, id))
      .returning({ id: candidates.id, interest: candidates.interest, updatedBy: candidates.updatedBy, updatedAt: candidates.updatedAt }),
    changeLogInsert(db, { entity: 'candidate', entityId: id, action: 'update', userId: user, before, at: now }),
  ]);
  return c.json(updated);
});

const krw = z.number().int().min(0).nullable();

// 화면은 항목 key 와 보고 있던 금액만 보낸다. 홀·종류·시기·조건·항목 이름은 서버가 지금 항목에서 읽는다.
const markBody = z.object({
  itemKey: z.string().min(1).max(64),
  amountKrw: krw,
  amountMaxKrw: krw,
  mark: z.enum(['confirmed', 'needs_check']),
  note: z.string().max(MARK_NOTE_MAX),
  quoteId: z.string().min(1).max(100).nullable(), // 상담 기록(quotes.id). 같은 단계의, 이 후보 것이거나 후보 없는 기록
  // 화면이 보던 후보의 lastResultId. 그 사이 새 결과가 왔으면(금액이 같아도) 받지 않는다.
  resultId: z.string().min(1).max(100),
});

// 표시가 가리킬 수 있는 상담 기록: 같은 단계에 있고, 후보가 없거나 이 후보에 붙은 기록.
function linkableQuote(db: DB, quoteId: string) {
  return exists(
    db
      .select({ one: sql`1` })
      .from(quotes)
      .where(
        and(
          eq(quotes.id, quoteId),
          eq(quotes.stageKey, candidates.stage),
          or(isNull(quotes.candidateId), eq(quotes.candidateId, candidates.id)),
        ),
      ),
  );
}

async function quoteLinkable(db: DB, quoteId: string, candidate: CandidateRow): Promise<boolean> {
  const [q] = await db.select().from(quotes).where(eq(quotes.id, quoteId));
  return !!q && q.stageKey === candidate.stage && (q.candidateId === null || q.candidateId === candidate.id);
}

// 표시는 지우거나 고치지 않고 쌓는다(고치는 API 없음).
// 화면이 본 결과(resultId)가 지금 후보의 결과와 다르면 받지 않는다. 읽은 뒤 저장 전에 재조사가 끼어드는 경우도
// 막도록 표시와 이력은 "후보의 last_result_id 가 아직 resultId 일 때만" 넣는다(한 batch, 같은 조건).
// 상담 기록(quoteId)도 같은 조건에 넣어, 확인 사이에 기록이 지워져도 없는 기록을 가리키는 표시가 남지 않게 한다.
app.post('/:id/marks', async (c) => {
  const id = c.req.param('id');
  const parsed = markBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request', issues: parsed.error.issues }, 400);
  const body = parsed.data;

  const db = getDb(c.env.DB);
  const [row] = await db.select().from(candidates).where(eq(candidates.id, id));
  const cand = row ? readCandidate(row) : null;
  if (!row || !cand) return c.json({ error: 'Not Found' }, 404);
  if (row.lastResultId !== body.resultId) return c.json({ error: 'amount_changed' }, 409);

  // 화면이 보던 항목이 그 금액 그대로 지금도 있어야 받는다
  const item = cand.priceItems.find((p) => p.key === body.itemKey);
  if (!item || item.amountKrw !== body.amountKrw || item.amountMaxKrw !== body.amountMaxKrw) {
    return c.json({ error: 'amount_changed' }, 409);
  }
  if (body.quoteId !== null && !(await quoteLinkable(db, body.quoteId, row))) return c.json({ error: 'unknown_quote' }, 400);

  const user = c.get('user');
  const now = nowMs();
  const mark: PriceMark = {
    id: crypto.randomUUID(),
    hallName: slotOf(cand, item).hallName,
    kind: item.kind,
    season: item.season,
    condition: item.condition,
    label: markLabelOf(cand, item),
    unit: item.unit,
    amountKrw: item.amountKrw,
    amountMaxKrw: item.amountMaxKrw,
    mark: body.mark,
    note: body.note,
    quoteId: body.quoteId,
    userId: user,
    createdAt: now,
  };
  const sameResult = and(
    eq(candidates.id, row.id),
    eq(candidates.lastResultId, body.resultId),
    body.quoteId === null ? undefined : linkableQuote(db, body.quoteId),
  );
  const [inserted] = await db.batch([
    db
      .insert(priceMarks)
      .select((qb) =>
        qb
          .select({
            id: sql<string>`${mark.id}`.as('id'),
            candidateId: candidates.id,
            hallName: sql<string>`${mark.hallName}`.as('hall_name'),
            kind: sql<PriceMark['kind']>`${mark.kind}`.as('kind'),
            season: sql<PriceMark['season']>`${mark.season}`.as('season'),
            condition: sql<string>`${mark.condition}`.as('condition'),
            label: sql<string>`${mark.label}`.as('label'),
            unit: sql<PriceMark['unit']>`${mark.unit}`.as('unit'),
            amountKrw: sql<number | null>`${mark.amountKrw}`.as('amount_krw'),
            amountMaxKrw: sql<number | null>`${mark.amountMaxKrw}`.as('amount_max_krw'),
            mark: sql<PriceMark['mark']>`${mark.mark}`.as('mark'),
            note: sql<string>`${mark.note}`.as('note'),
            quoteId: sql<string | null>`${mark.quoteId}`.as('quote_id'),
            userId: sql<PriceMark['userId']>`${mark.userId}`.as('user_id'),
            createdAt: sql<number>`${mark.createdAt}`.as('created_at'),
          })
          .from(candidates)
          .where(sameResult),
      )
      .returning({ id: priceMarks.id }),
    changeLogInsertWhere(db, candidates, sameResult, { entity: 'price_mark', entityId: mark.id, action: 'create', userId: user, before: null, at: now }),
  ]);
  if (inserted.length === 0) {
    if (body.quoteId !== null && !(await quoteLinkable(db, body.quoteId, row))) return c.json({ error: 'unknown_quote' }, 400);
    return c.json({ error: 'amount_changed' }, 409);
  }
  return c.json(mark, 201);
});

export default app;
