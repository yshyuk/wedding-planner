import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { STAGES } from '../shared/stages.ts';
import { guideOf, GUIDES } from './content/guides';
import type { DB } from './db/client';
import { stages, todos, wedding } from './db/schema';

export const WEDDING_ID = 1;

// 모든 /api/* 요청 앞에서 부른다. 평소에는 건수 확인 한 번으로 끝나고,
// 빠진 행이 있거나 안내가 비어 있는 단계가 있을 때만 넣는다.
//
// 안내와 할 일 초안은 그 단계의 guide_json 이 비어 있을 때 한 번만 넣는다. 안내를 고치는 API 는
// 항상 값을 넣으므로(비울 수 없다) guide_json 이 채워진 단계는 다시 건드리지 않는다:
// 두 사람이 고친 안내를 덮어쓰지 않고, 지운 할 일도 되살리지 않는다.
// 할 일 넣기와 안내 채우기는 같은 batch(한 트랜잭션) 안에서 "guide_json 이 비어 있으면" 조건으로 실행하므로
// 두 요청이 동시에 와도 한쪽만 넣는다.
export async function ensureSeed(db: DB, now: number): Promise<void> {
  const [row] = await db
    .select({
      weddingRows: count(),
      stageRows: sql<number>`(select count(*) from ${stages})`,
      // 목록에 없는 key 의 행은 채울 수 없으므로 세지 않는다(세면 매 요청마다 넣기를 시도한다)
      unseededStages: sql<number>`(select count(*) from ${stages} where ${isNull(stages.guideJson)} and ${inArray(stages.key, STAGES.map((s) => s.key))})`,
    })
    .from(wedding);
  if (row.weddingRows >= 1 && row.stageRows >= STAGES.length && row.unseededStages === 0) return;

  const seedGuides = STAGES.flatMap((s) => {
    // 그 단계의 행이 있고 안내가 비어 있을 때만 한 행이 나온다
    const unseeded = and(eq(stages.key, s.key), isNull(stages.guideJson));
    const todoInserts = GUIDES[s.key].todos.map((t) =>
      db.insert(todos).select((qb) =>
        qb
          .select({
            id: sql<string>`${crypto.randomUUID()}`.as('id'),
            stageKey: sql<string>`${s.key}`.as('stage_key'),
            text: sql<string>`${t.text}`.as('text'),
            dueMonthsBefore: sql<number | null>`${t.dueMonthsBefore}`.as('due_months_before'),
            done: sql<boolean>`0`.as('done'),
            assignee: sql<null>`null`.as('assignee'),
            memo: sql<string>`''`.as('memo'),
            // 단계에 이미 있던 할 일(직접 넣은 것) 뒤에 붙인다
            sort: sql<number>`(select coalesce(max(${todos.sort}), -1) + 1 from ${todos} where ${todos.stageKey} = ${s.key})`.as('sort'),
            updatedBy: sql<null>`null`.as('updated_by'),
            updatedAt: sql<number>`${now}`.as('updated_at'),
          })
          .from(stages)
          .where(unseeded),
      ),
    );
    const fillGuide = db.update(stages).set({ guideJson: JSON.stringify(guideOf(s.key)) }).where(unseeded);
    return [...todoInserts, fillGuide];
  });

  await db.batch([
    db.insert(wedding).values({ id: WEDDING_ID, updatedAt: now }).onConflictDoNothing(),
    db
      .insert(stages)
      .values(STAGES.map((s) => ({ key: s.key, status: 'not_started' as const, updatedAt: now })))
      .onConflictDoNothing(),
    ...seedGuides,
  ]);
}
