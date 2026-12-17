import { sql, type SQL } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { DB } from './db/client';
import { changeLog } from './db/schema';
import type { UserId } from './types';

export type ChangeEntry = {
  entity: string;
  entityId: string;
  action: 'create' | 'update' | 'delete';
  userId: UserId;
  before: unknown;
  at: number;
};

// 이력 행을 넣는 문장. 실행하지 않고 돌려주므로 변경 문장과 함께
// db.batch([변경, changeLogInsert(db, e)]) 로 묶어 같이 커밋되게 한다.
// before 가 null/undefined(새로 만든 경우)면 before_json 은 null.
export function changeLogInsert(db: DB, e: ChangeEntry) {
  return db.insert(changeLog).values({
    entity: e.entity,
    entityId: e.entityId,
    action: e.action,
    userId: e.userId,
    at: e.at,
    beforeJson: e.before == null ? null : JSON.stringify(e.before),
  });
}

// 이력 행을 "table 에 where 에 맞는 행이 있을 때만" 넣는 문장. 변경 문장과 같은 batch·같은 조건으로 묶어,
// 그 사이 행이 지워졌거나 조건이 바뀌었으면 변경도 이력도 남지 않게 한다.
export function changeLogInsertWhere(db: DB, table: SQLiteTable, where: SQL | undefined, e: ChangeEntry) {
  const beforeJson = e.before == null ? null : JSON.stringify(e.before);
  return db.insert(changeLog).select((qb) =>
    qb
      .select({
        id: sql<null>`null`.as('id'),
        entity: sql<string>`${e.entity}`.as('entity'),
        entityId: sql<string>`${e.entityId}`.as('entity_id'),
        action: sql<ChangeEntry['action']>`${e.action}`.as('action'),
        userId: sql<ChangeEntry['userId']>`${e.userId}`.as('user_id'),
        at: sql<number>`${e.at}`.as('at'),
        beforeJson: sql<string | null>`${beforeJson}`.as('before_json'),
      })
      .from(table)
      .where(where),
  );
}

// 이력만 따로 남길 때. 변경과 함께 남길 때는 changeLogInsert 를 db.batch 에 넣는다.
export async function logChange(db: DB, e: ChangeEntry): Promise<void> {
  await changeLogInsert(db, e);
}
