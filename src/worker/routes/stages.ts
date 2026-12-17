import { Hono } from 'hono';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  type Guide,
  isStageKey,
  recommendedWindow,
  STAGE_STATUSES,
  STAGES,
  type StageView,
  suggestAllocation,
} from '../../shared/stages.ts';
import { changeLogInsert } from '../audit';
import { guideOf } from '../content/guides';
import { nowMs } from '../clock';
import { getDb, type DB } from '../db/client';
import { stages } from '../db/schema';
import type { AppEnv } from '../types';
import { readWedding } from './wedding';
import { MAX_KRW } from '../../shared/money.ts';

const app = new Hono<AppEnv>();

type StageRow = typeof stages.$inferSelect;
type WindowBase = Parameters<typeof recommendedWindow>[1];

// guide_json 은 ensureSeed 가 채우고 PUT 이 검사한 값만 넣는다. 혹시 비어 있으면 초안을 보여 준다.
function readGuide(row: StageRow, key: StageView['key']): Guide {
  return row.guideJson ? (JSON.parse(row.guideJson) as Guide) : guideOf(key);
}

// 이력의 "바꾸기 전 값"에는 단계 행에서 안내(guideJson)를 뺀 것만 남긴다
function stageBefore(row: StageRow) {
  const { guideJson: _guide, ...before } = row;
  return before;
}

function toView(row: StageRow, base: WindowBase): StageView | null {
  const def = STAGES.find((s) => s.key === row.key);
  if (!def) return null;
  return {
    key: def.key,
    label: def.label,
    status: row.status,
    budgetKrw: row.budgetKrw,
    window: recommendedWindow(def.key, base),
    research: def.research,
    checklistOnly: def.checklistOnly,
    guide: readGuide(row, def.key),
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt,
  };
}

// STAGES 순서대로. 목록에 없는 key 의 행은 보이지 않는다. GET /api/home 도 쓴다.
export async function listStageViews(db: DB, base: WindowBase): Promise<StageView[]> {
  const rows = await db.select().from(stages);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return STAGES.flatMap((s) => {
    const row = byKey.get(s.key);
    const view = row ? toView(row, base) : null;
    return view ? [view] : [];
  });
}

app.get('/', async (c) => {
  const db = getDb(c.env.DB);
  return c.json(await listStageViews(db, await readWedding(db)));
});

const stagePatch = z
  .object({
    status: z.enum(STAGE_STATUSES).optional(),
    budgetKrw: z.number().int().min(0).max(MAX_KRW).nullable().optional(),
  })
  .refine((p) => p.status !== undefined || p.budgetKrw !== undefined, 'nothing to change');

app.patch('/:key', async (c) => {
  const key = c.req.param('key');
  if (!isStageKey(key)) return c.json({ error: 'Not Found' }, 404);
  const parsed = stagePatch.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid stage change', issues: parsed.error.issues }, 400);

  const db = getDb(c.env.DB);
  const user = c.get('user');
  const now = nowMs();
  const [beforeRow] = await db.select().from(stages).where(eq(stages.key, key));
  if (!beforeRow) return c.json({ error: 'Not Found' }, 404);
  const before = stageBefore(beforeRow);
  // 변경과 이력 행을 한 batch 로 묶어 같이 커밋한다
  const [[row]] = await db.batch([
    db
      .update(stages)
      .set({ ...parsed.data, updatedBy: user, updatedAt: now })
      .where(eq(stages.key, key))
      .returning(),
    changeLogInsert(db, { entity: 'stage', entityId: key, action: 'update', userId: user, before, at: now }),
  ]);
  return c.json(toView(row, await readWedding(db)));
});

const line = z.string().trim().min(1).max(1000);
const guideBody = z.object({
  decide: z.array(line).max(50),
  lookInto: z.array(line).max(50),
  costRange: z.string().trim().max(2000),
  cautions: z.array(line).max(50),
  questions: z.array(line).max(50),
  sources: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(300),
        url: z.url({ protocol: /^https?$/ }).max(2000),
      }),
    )
    .max(50),
  writtenAt: z.iso.date(),
});

// 안내 전체 교체. 이력에는 바꾸기 전 안내를 남긴다.
app.put('/:key/guide', async (c) => {
  const key = c.req.param('key');
  if (!isStageKey(key)) return c.json({ error: 'Not Found' }, 404);
  const parsed = guideBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid guide', issues: parsed.error.issues }, 400);

  const db = getDb(c.env.DB);
  const user = c.get('user');
  const now = nowMs();
  const [beforeRow] = await db.select().from(stages).where(eq(stages.key, key));
  if (!beforeRow) return c.json({ error: 'Not Found' }, 404);
  const guide: Guide = parsed.data;
  const [[row]] = await db.batch([
    db
      .update(stages)
      .set({ guideJson: JSON.stringify(guide), updatedBy: user, updatedAt: now })
      .where(eq(stages.key, key))
      .returning(),
    changeLogInsert(db, {
      entity: 'stage_guide',
      entityId: key,
      action: 'update',
      userId: user,
      before: readGuide(beforeRow, key),
      at: now,
    }),
  ]);
  return c.json(toView(row, await readWedding(db)));
});

// 전체 예산을 비율대로 나눠, 예산이 비어 있는 단계만 채운다. 채운 단계마다 이력을 남긴다.
app.post('/suggest-budget', async (c) => {
  const db = getDb(c.env.DB);
  const user = c.get('user');
  const now = nowMs();
  const w = await readWedding(db);
  if (w.totalBudgetKrw === null) return c.json({ error: '전체 예산이 없습니다' }, 400);

  const alloc = suggestAllocation(w.totalBudgetKrw);
  const empty = (await db.select().from(stages)).filter((r) => r.budgetKrw === null && isStageKey(r.key));
  const changes = empty.flatMap((r) => {
    const key = r.key as StageView['key'];
    return [
      // 그 사이 다른 요청이 예산을 넣었으면 건드리지 않는다
      db
        .update(stages)
        .set({ budgetKrw: alloc[key], updatedBy: user, updatedAt: now })
        .where(and(eq(stages.key, key), isNull(stages.budgetKrw))),
      changeLogInsert(db, { entity: 'stage', entityId: key, action: 'update', userId: user, before: stageBefore(r), at: now }),
    ];
  });
  if (changes.length > 0) {
    const [first, ...rest] = changes;
    await db.batch([first, ...rest]);
  }
  return c.json(await listStageViews(db, w));
});

export default app;
