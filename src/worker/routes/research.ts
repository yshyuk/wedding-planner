import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { OPTION_CODES, RESEARCH_OPTIONS, type OptionCode } from '../../shared/research/options.ts';
import { researchInputSchema, type ResearchInput } from '../../shared/research/schema.ts';
import { nowMs } from '../clock';
import { getDb, type DB } from '../db/client';
import { stages } from '../db/schema';
import { createRequest, latestRequestView, retryRequest } from '../research/attempts';
import type { AppEnv } from '../types';
import { latestResult, listCandidateViews } from './candidates';
import { readWedding } from './wedding';

const app = new Hono<AppEnv>();

export const REQUEST_MEMO_MAX = 1000;

// 화면에는 코드와 이름만 준다(promptText 는 조사 지시문용)
const OPTION_LIST = RESEARCH_OPTIONS.map(({ code, label }) => ({ code, label }));

// 선택지, 최근 요청, 최근 결과, 후보 목록. 총액은 지금의 하객 수로 계산한다(결혼 정보에 없으면 최근 요청의 값).
app.get('/venue', async (c) => {
  const db = getDb(c.env.DB);
  const [request, w] = await Promise.all([latestRequestView(db, 'venue', nowMs()), readWedding(db)]);
  const guestCount = w.guestCount ?? request?.input.guestCount ?? null;
  const candidates = await listCandidateViews(db, 'venue', guestCount);
  const latest = await latestResult(db, 'venue', candidates);
  return c.json({ options: OPTION_LIST, request, latest, guestCount, candidates });
});

const requestBody = z.object({
  options: z
    .array(z.enum(OPTION_CODES))
    .refine((xs) => new Set(xs).size === xs.length, 'duplicate option'),
  // 두 사람이 읽는 글. 조사 프로그램에는 보내지 않는다.
  memo: z.string().max(REQUEST_MEMO_MAX),
});

type Missing = 'regions' | 'guestCount' | 'period';

// 그 시점의 결혼 정보로 조사 입력을 만든다. 사용자가 쓴 글(취향 메모·요청 메모)은 넣지 않고,
// 일곱 키를 하나씩 적어 만든 뒤 strict 스키마로 검사하므로 다른 값이 끼어들 수 없다.
async function buildVenueInput(
  db: DB,
  options: OptionCode[],
): Promise<{ ok: true; input: ResearchInput } | { ok: false; missing: Missing[] } | { ok: false; invalid: true }> {
  const w = await readWedding(db);
  const [venueStage] = await db.select({ budgetKrw: stages.budgetKrw }).from(stages).where(eq(stages.key, 'venue'));

  // 설정 화면은 희망 기간이나 확정 날짜 중 하나를 저장한다. 확정 날짜만 있으면 그 달을 기간으로 쓴다.
  const confirmedMonth = w.confirmedDate?.slice(0, 7) ?? null;
  const periodStart = w.periodStart ?? confirmedMonth;
  const periodEnd = w.periodStart !== null ? (w.periodEnd ?? w.periodStart) : confirmedMonth;

  const missing: Missing[] = [];
  if (w.regions.length === 0) missing.push('regions');
  if (w.guestCount === null) missing.push('guestCount');
  if (periodStart === null || periodEnd === null) missing.push('period');
  if (missing.length > 0 || w.guestCount === null || periodStart === null || periodEnd === null) return { ok: false, missing };

  const input = researchInputSchema.safeParse({
    stage: 'venue',
    regions: w.regions,
    guestCount: w.guestCount,
    periodStart,
    periodEnd,
    budgetKrw: venueStage?.budgetKrw ?? null,
    options,
  } satisfies ResearchInput);
  return input.success ? { ok: true, input: input.data } : { ok: false, invalid: true };
}

app.post('/venue', async (c) => {
  const parsed = requestBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request', issues: parsed.error.issues }, 400);

  const db = getDb(c.env.DB);
  const built = await buildVenueInput(db, parsed.data.options);
  if (!built.ok) {
    return 'missing' in built
      ? c.json({ error: 'wedding_info_missing', missing: built.missing }, 400)
      : c.json({ error: 'invalid_wedding_info' }, 400);
  }

  const r = await createRequest(db, { input: built.input, memo: parsed.data.memo, userId: c.get('user'), now: nowMs() });
  if (!r.ok) return c.json({ error: r.error }, 409);
  return c.json({ id: r.id }, 201);
});

app.post('/requests/:id/retry', async (c) => {
  const db = getDb(c.env.DB);
  const r = await retryRequest(db, c.req.param('id'), c.get('user'), nowMs());
  if (!r.ok) return c.json({ error: r.error }, 409);
  return c.json({ ok: true });
});

export default app;
