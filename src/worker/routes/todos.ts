import { Hono } from 'hono';
import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { TODO_ASSIGNEES, type Todo } from '../../shared/nowTasks.ts';
import { isStageKey } from '../../shared/stages.ts';
import { changeLogInsert, changeLogInsertWhere } from '../audit';
import { nowMs } from '../clock';
import { getDb, type DB } from '../db/client';
import { todos } from '../db/schema';
import type { AppEnv } from '../types';

// /api 아래에 붙는다: /stages/:key/todos, /todos/:id
const app = new Hono<AppEnv>();

type TodoRow = typeof todos.$inferSelect;

// 목록에 없는 단계의 행은 null(보이지 않는다)
export function toTodo(row: TodoRow): Todo | null {
  const { stageKey } = row;
  if (!isStageKey(stageKey)) return null;
  return { ...row, stageKey };
}

// 모든 할 일(GET /api/home 용). 단계 안 sort 순서.
export async function listTodos(db: DB): Promise<Todo[]> {
  const rows = await db.select().from(todos).orderBy(asc(todos.sort));
  return rows.flatMap((r) => toTodo(r) ?? []);
}

const text = z.string().trim().min(1).max(500);
const dueMonthsBefore = z.number().int().min(0).max(36).nullable();

const todoCreate = z.object({ text, dueMonthsBefore: dueMonthsBefore.optional() });

const todoPatch = z
  .object({
    text: text.optional(),
    done: z.boolean().optional(),
    assignee: z.enum(TODO_ASSIGNEES).nullable().optional(),
    memo: z.string().max(5000).optional(),
    dueMonthsBefore: dueMonthsBefore.optional(),
  })
  .refine((p) => Object.values(p).some((v) => v !== undefined), 'nothing to change');

app.get('/stages/:key/todos', async (c) => {
  const key = c.req.param('key');
  if (!isStageKey(key)) return c.json({ error: 'Not Found' }, 404);
  const rows = await getDb(c.env.DB).select().from(todos).where(eq(todos.stageKey, key)).orderBy(asc(todos.sort));
  return c.json(rows.flatMap((r) => toTodo(r) ?? []));
});

app.post('/stages/:key/todos', async (c) => {
  const key = c.req.param('key');
  if (!isStageKey(key)) return c.json({ error: 'Not Found' }, 404);
  const parsed = todoCreate.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid todo', issues: parsed.error.issues }, 400);

  const db = getDb(c.env.DB);
  const user = c.get('user');
  const now = nowMs();
  const id = crypto.randomUUID();
  // 변경과 이력 행을 한 batch 로 묶어 같이 커밋한다. sort 는 같은 문장 안에서 그 단계의 끝 번호를 잡는다.
  const [[row]] = await db.batch([
    db
      .insert(todos)
      .values({
        id,
        stageKey: key,
        text: parsed.data.text,
        dueMonthsBefore: parsed.data.dueMonthsBefore ?? null,
        sort: sql`(select coalesce(max(${todos.sort}), -1) + 1 from ${todos} where ${todos.stageKey} = ${key})`,
        updatedBy: user,
        updatedAt: now,
      })
      .returning(),
    changeLogInsert(db, { entity: 'todo', entityId: id, action: 'create', userId: user, before: null, at: now }),
  ]);
  return c.json(toTodo(row), 201);
});

app.patch('/todos/:id', async (c) => {
  const id = c.req.param('id');
  const parsed = todoPatch.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Invalid todo change', issues: parsed.error.issues }, 400);

  const db = getDb(c.env.DB);
  const user = c.get('user');
  const now = nowMs();
  const [before] = await db.select().from(todos).where(eq(todos.id, id));
  if (!before) return c.json({ error: 'Not Found' }, 404);
  // 읽은 뒤 다른 사람이 지웠으면 고치지도 이력을 남기지도 않는다(이력 문장도 행이 있을 때만 넣는다)
  const [, [row]] = await db.batch([
    changeLogInsertWhere(db, todos, eq(todos.id, id), { entity: 'todo', entityId: id, action: 'update', userId: user, before, at: now }),
    db
      .update(todos)
      .set({ ...parsed.data, updatedBy: user, updatedAt: now })
      .where(eq(todos.id, id))
      .returning(),
  ]);
  if (!row) return c.json({ error: 'Not Found' }, 404);
  return c.json(toTodo(row));
});

app.delete('/todos/:id', async (c) => {
  const id = c.req.param('id');
  const db = getDb(c.env.DB);
  const user = c.get('user');
  const now = nowMs();
  const [before] = await db.select().from(todos).where(eq(todos.id, id));
  if (!before) return c.json({ error: 'Not Found' }, 404);
  await db.batch([
    db.delete(todos).where(eq(todos.id, id)),
    changeLogInsert(db, { entity: 'todo', entityId: id, action: 'delete', userId: user, before, at: now }),
  ]);
  return c.body(null, 204);
});

export default app;
