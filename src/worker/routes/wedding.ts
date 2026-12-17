import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { MAX_KRW } from '../../shared/money.ts';
import { isRegionCode } from '../../shared/regions.ts';
import type { WeddingInfo, WeddingView } from '../../shared/stages.ts';
import { compareMonth, isValidDate, isValidMonth } from '../../shared/time.ts';
import { changeLogInsert } from '../audit';
import { nowMs } from '../clock';
import { getDb, type DB } from '../db/client';
import { wedding } from '../db/schema';
import { WEDDING_ID } from '../seed';
import type { AppEnv } from '../types';

const app = new Hono<AppEnv>();

const month = z.string().refine(isValidMonth, 'YYYY-MM');

// PUT 은 전체 교체라 모든 키가 있어야 한다(비울 값은 null).
const weddingBody = z
  .object({
    periodStart: month.nullable(),
    periodEnd: month.nullable(),
    confirmedDate: z.string().refine(isValidDate, 'YYYY-MM-DD').nullable(),
    regions: z
      .array(z.string().refine(isRegionCode, 'unknown region'))
      .refine((rs) => new Set(rs).size === rs.length, 'duplicate region'),
    guestCount: z.number().int().min(1).max(2000).nullable(),
    totalBudgetKrw: z.number().int().min(0).max(MAX_KRW).nullable(),
    tasteMemo: z.string().max(5000),
  })
  .refine(
    (w) => w.periodEnd === null || (w.periodStart !== null && compareMonth(w.periodStart, w.periodEnd) <= 0),
    { message: 'periodEnd needs periodStart on or before it', path: ['periodEnd'] },
  ) satisfies z.ZodType<WeddingInfo>;

type WeddingRow = typeof wedding.$inferSelect;

function toView(row: WeddingRow): WeddingView {
  return {
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
    confirmedDate: row.confirmedDate,
    regions: JSON.parse(row.regionsJson) as string[],
    guestCount: row.guestCount,
    totalBudgetKrw: row.totalBudgetKrw,
    tasteMemo: row.tasteMemo,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt,
  };
}

export async function readWedding(db: DB): Promise<WeddingView> {
  const [row] = await db.select().from(wedding).where(eq(wedding.id, WEDDING_ID));
  if (!row) throw new Error('wedding row missing (ensureSeed not run?)');
  return toView(row);
}

app.get('/', async (c) => c.json(await readWedding(getDb(c.env.DB))));

app.put('/', async (c) => {
  const parsed = weddingBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid wedding info', issues: parsed.error.issues }, 400);

  const db = getDb(c.env.DB);
  const user = c.get('user');
  const now = nowMs();
  const before = await readWedding(db);
  const { regions, ...rest } = parsed.data;
  // 변경과 이력 행을 한 batch 로 묶어 같이 커밋한다
  const [[row]] = await db.batch([
    db
      .update(wedding)
      .set({ ...rest, regionsJson: JSON.stringify(regions), updatedBy: user, updatedAt: now })
      .where(eq(wedding.id, WEDDING_ID))
      .returning(),
    changeLogInsert(db, { entity: 'wedding', entityId: String(WEDDING_ID), action: 'update', userId: user, before, at: now }),
  ]);
  return c.json(toView(row));
});

export default app;
