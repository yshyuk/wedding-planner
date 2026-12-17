// 예산 화면(설계서 §6.4, §13 예시 3). 단계마다 배분·계약·가용·지급·미지급을 기록에서 매번 계산한다(저장하지 않는다).
import { Hono } from 'hono';
import { eq, sql } from 'drizzle-orm';
import { stageBudget, totalBudget, type StageBudget } from '../../shared/budget.ts';
import { STAGES, type StageKey } from '../../shared/stages.ts';
import { getDb } from '../db/client';
import { quotes, stages, wedding } from '../db/schema';
import { WEDDING_ID } from '../seed';
import type { AppEnv } from '../types';
import { groupPayments, paymentsQuery } from './quotes';

const app = new Hono<AppEnv>();

export type BudgetView = {
  totalBudgetKrw: number | null;
  stages: ({ key: StageKey; label: string } & StageBudget)[];
  total: StageBudget;
};

// 배분은 단계 행의 budgetKrw. 기록이 없는 단계도 STAGES 순서대로 모두 넣는다.
app.get('/', async (c) => {
  const db = getDb(c.env.DB);
  // 네 읽기를 한 batch(한 스냅샷)로. 읽는 사이 계약으로 바뀐 기록이 지급 0 으로 보이지 않게 한다.
  const [weddingRows, stageRows, contracted, paymentRows] = await db.batch([
    db.select({ totalBudgetKrw: wedding.totalBudgetKrw }).from(wedding).where(eq(wedding.id, WEDDING_ID)),
    db.select({ key: stages.key, budgetKrw: stages.budgetKrw }).from(stages),
    db.select().from(quotes).where(eq(quotes.status, 'contracted')),
    paymentsQuery(db, sql`(select ${quotes.id} from ${quotes} where ${quotes.status} = 'contracted')`),
  ]);
  const ps = groupPayments(paymentRows);

  const allocation = new Map(stageRows.map((r) => [r.key, r.budgetKrw]));
  const rows = STAGES.map((s) => ({
    key: s.key,
    label: s.label,
    ...stageBudget(
      allocation.get(s.key) ?? null,
      contracted
        .filter((q) => q.stageKey === s.key)
        .map((q) => ({ status: q.status, contractAmountKrw: q.contractAmountKrw, payments: ps.get(q.id) ?? [] })),
    ),
  }));
  const view: BudgetView = { totalBudgetKrw: weddingRows[0]?.totalBudgetKrw ?? null, stages: rows, total: totalBudget(rows) };
  return c.json(view);
});

export default app;
