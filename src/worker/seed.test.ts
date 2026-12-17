import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { STAGES } from '../shared/stages.ts';
import { GUIDES } from './content/guides';
import { getDb } from './db/client';
import { stages, todos } from './db/schema';
import { ensureSeed } from './seed';
import { createTestEnv, resetDb } from './test/env';
import type { Bindings } from './types';

let env: Bindings;
let dispose: () => Promise<void>;
const T0 = Date.UTC(2027, 0, 10, 3, 0, 0);

beforeAll(async () => {
  ({ env, dispose } = await createTestEnv());
});
afterAll(async () => {
  await dispose();
});
beforeEach(async () => {
  await resetDb(env);
});

const totalSeedTodos = STAGES.reduce((n, s) => n + GUIDES[s.key].todos.length, 0);

describe('ensureSeed', () => {
  it('단계 8행과 안내, 할 일 초안을 넣는다', async () => {
    const db = getDb(env.DB);
    await ensureSeed(db, T0);
    const stageRows = await db.select().from(stages);
    expect(stageRows).toHaveLength(8);
    for (const row of stageRows) {
      const { todos: _t, ...guide } = GUIDES[row.key as keyof typeof GUIDES];
      expect(JSON.parse(row.guideJson!)).toEqual(guide);
    }
    const todoRows = await db.select().from(todos);
    expect(todoRows).toHaveLength(totalSeedTodos);
    const venue = todoRows.filter((t) => t.stageKey === 'venue').sort((a, b) => a.sort - b.sort);
    expect(venue.map((t) => t.text)).toEqual(GUIDES.venue.todos.map((t) => t.text));
    expect(venue.map((t) => t.sort)).toEqual(GUIDES.venue.todos.map((_, i) => i));
    expect(venue.every((t) => t.updatedBy === null && !t.done)).toBe(true);
  });

  it('두 번 불러도 행 수가 같다', async () => {
    const db = getDb(env.DB);
    await ensureSeed(db, T0);
    await ensureSeed(db, T0 + 1);
    expect(await db.select().from(stages)).toHaveLength(8);
    expect(await db.select().from(todos)).toHaveLength(totalSeedTodos);
  });

  it('지운 할 일은 다시 불러도 되살아나지 않는다', async () => {
    const db = getDb(env.DB);
    await ensureSeed(db, T0);
    const [first] = await db.select().from(todos).where(eq(todos.stageKey, 'venue'));
    await db.delete(todos).where(eq(todos.id, first.id));
    await ensureSeed(db, T0 + 1);
    const after = await db.select().from(todos);
    expect(after).toHaveLength(totalSeedTodos - 1);
    expect(after.some((t) => t.id === first.id)).toBe(false);
  });

  it('고친 안내는 덮어쓰지 않는다', async () => {
    const db = getDb(env.DB);
    await ensureSeed(db, T0);
    const edited = JSON.stringify({ ...GUIDES.venue, todos: undefined, costRange: '우리가 고침' });
    await db.update(stages).set({ guideJson: edited }).where(eq(stages.key, 'venue'));
    await ensureSeed(db, T0 + 1);
    const [row] = await db.select().from(stages).where(eq(stages.key, 'venue'));
    expect(row.guideJson).toBe(edited);
  });

  it('Task 3 까지의 DB(단계 행은 있고 안내가 비어 있음)에는 안내와 할 일을 한 번만 채운다', async () => {
    const db = getDb(env.DB);
    await db.batch([
      db.insert(stages).values(STAGES.map((s) => ({ key: s.key, status: 'not_started' as const, updatedAt: T0 }))),
      db.insert(todos).values({ id: 'mine', stageKey: 'venue', text: '직접 넣은 할 일', sort: 0, updatedAt: T0 }),
    ]);
    await ensureSeed(db, T0);
    await ensureSeed(db, T0 + 1);
    const rows = await db.select().from(stages);
    expect(rows.every((r) => r.guideJson !== null)).toBe(true);
    const todoRows = await db.select().from(todos);
    expect(todoRows).toHaveLength(totalSeedTodos + 1);
    // 이미 있던 할 일 뒤에 붙는다
    const venue = todoRows.filter((t) => t.stageKey === 'venue').sort((a, b) => a.sort - b.sort);
    expect(venue[0].id).toBe('mine');
    expect(new Set(venue.map((t) => t.sort)).size).toBe(venue.length);
  });
});
