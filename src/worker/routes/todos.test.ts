import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { kstDate } from '../../shared/time.ts';
import app from '../index';
import { nowMs } from '../clock';
import { createTestEnv, loginAs, resetDb } from '../test/env';
import type { Bindings, UserId } from '../types';

let env: Bindings;
let dispose: () => Promise<void>;
const cookies: Partial<Record<UserId, string>> = {};

// KST 로는 2027-01-01 오전 — UTC 날짜(2026-12-31)와 다르다
const T0 = Date.UTC(2026, 11, 31, 18, 0, 0);

beforeAll(async () => {
  ({ env, dispose } = await createTestEnv());
});
afterAll(async () => {
  await dispose();
});
beforeEach(async () => {
  await resetDb(env);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  cookies.u1 = await loginAs(env, 'u1');
  cookies.u2 = await loginAs(env, 'u2');
  // 로그인 요청에서 ensureSeed 가 넣은 할 일 초안을 비운다(안내는 채워졌으므로 다시 들어오지 않는다).
  // 초안 자체는 seed.test.ts 에서 검사한다.
  await env.DB.prepare('DELETE FROM todos').run();
});
afterEach(() => {
  vi.useRealTimers();
});

async function get(path: string, user: UserId = 'u1'): Promise<any> {
  const res = await app.request(path, { headers: { cookie: cookies[user]! } }, env);
  expect(res.status).toBe(200);
  return res.json();
}

function send(method: string, path: string, body?: unknown, user: UserId = 'u1') {
  return app.request(
    path,
    {
      method,
      headers: { cookie: cookies[user]!, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );
}

async function addTodo(stage: string, body: unknown, user: UserId = 'u1'): Promise<any> {
  const res = await send('POST', `/api/stages/${stage}/todos`, body, user);
  expect(res.status).toBe(201);
  return res.json();
}

describe('할 일', () => {
  it('추가하면 그 단계 목록 끝에 보인다', async () => {
    const a = await addTodo('venue', { text: '웨딩홀 세 곳 둘러보기', dueMonthsBefore: 12 });
    const b = await addTodo('venue', { text: '계약금 확인' }, 'u2');
    expect(a).toMatchObject({
      stageKey: 'venue',
      text: '웨딩홀 세 곳 둘러보기',
      dueMonthsBefore: 12,
      done: false,
      assignee: null,
      memo: '',
      updatedBy: 'u1',
      updatedAt: T0,
    });
    expect(typeof a.id).toBe('string');
    expect(b.sort).toBeGreaterThan(a.sort);
    const list = await get('/api/stages/venue/todos');
    expect(list.map((t: any) => t.text)).toEqual(['웨딩홀 세 곳 둘러보기', '계약금 확인']);
    expect(await get('/api/stages/sdm/todos')).toEqual([]);

    const log = await env.DB.prepare('select * from change_log where entity = ? order by id').bind('todo').all();
    expect(log.results.map((r) => [r.action, r.entity_id, r.before_json])).toEqual([
      ['create', a.id, null],
      ['create', b.id, null],
    ]);
  });

  it('PATCH 로 완료·담당을 바꾸면 고친 사람과 이력이 남는다', async () => {
    const t = await addTodo('sdm', { text: '드레스 투어 예약' });
    const res = await send('PATCH', `/api/todos/${t.id}`, { done: true, assignee: 'both' }, 'u2');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: t.id, done: true, assignee: 'both', updatedBy: 'u2' });
    const [saved] = await get('/api/stages/sdm/todos');
    expect(saved).toMatchObject({ done: true, assignee: 'both', updatedBy: 'u2', text: '드레스 투어 예약' });

    const log = await env.DB.prepare('select * from change_log where entity = ? and action = ?').bind('todo', 'update').all();
    expect(log.results).toHaveLength(1);
    expect(log.results[0].user_id).toBe('u2');
    expect(JSON.parse(log.results[0].before_json as string)).toMatchObject({ done: false, assignee: null });
  });

  it('틀린 값은 400, 없는 단계·할 일은 404', async () => {
    const t = await addTodo('sdm', { text: '드레스 투어 예약' });
    expect((await send('PATCH', `/api/todos/${t.id}`, { assignee: 'someone' })).status).toBe(400);
    expect((await send('PATCH', `/api/todos/${t.id}`, {})).status).toBe(400);
    expect((await send('PATCH', `/api/todos/${t.id}`, { text: '   ' })).status).toBe(400);
    expect((await send('PATCH', `/api/todos/${t.id}`, { dueMonthsBefore: -1 })).status).toBe(400);
    expect((await send('POST', '/api/stages/sdm/todos', { text: '' })).status).toBe(400);
    expect((await send('POST', '/api/stages/sdm/todos', { text: 'x', dueMonthsBefore: 1.5 })).status).toBe(400);
    expect((await send('POST', '/api/stages/nope/todos', { text: 'x' })).status).toBe(404);
    expect((await send('GET', '/api/stages/nope/todos')).status).toBe(404);
    expect((await send('PATCH', '/api/todos/missing', { done: true })).status).toBe(404);
    expect((await send('DELETE', '/api/todos/missing')).status).toBe(404);
  });

  it('읽은 뒤 다른 사람이 지운 할 일을 고치면 404 이고 이력이 남지 않는다', async () => {
    const t = await addTodo('sdm', { text: '드레스 투어 예약' });
    // 고치는 batch 직전에 다른 사람이 지운 상황
    const db = env.DB;
    const racing = new Proxy(db, {
      get(target, key) {
        if (key === 'batch') {
          return async (stmts: D1PreparedStatement[]) => {
            await target.prepare('delete from todos where id = ?').bind(t.id).run();
            return target.batch(stmts);
          };
        }
        const v = Reflect.get(target, key);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    const res = await app.request(
      `/api/todos/${t.id}`,
      { method: 'PATCH', headers: { cookie: cookies.u1!, 'Content-Type': 'application/json' }, body: JSON.stringify({ done: true }) },
      { ...env, DB: racing },
    );
    expect(res.status).toBe(404);
    const log = await env.DB.prepare('select count(*) as n from change_log where entity = ? and action = ?').bind('todo', 'update').first<{ n: number }>();
    expect(log!.n).toBe(0);
  });

  it('삭제하면 목록에서 빠지고 이력에 지운 내용이 남는다', async () => {
    const t = await addTodo('gifts', { text: '반지 고르기', dueMonthsBefore: 4 });
    await send('PATCH', `/api/todos/${t.id}`, { memo: '종로 쪽' });
    const res = await send('DELETE', `/api/todos/${t.id}`, undefined, 'u2');
    expect(res.status).toBe(204);
    expect(await get('/api/stages/gifts/todos')).toEqual([]);

    const row = await env.DB.prepare('select * from change_log where entity = ? and action = ?').bind('todo', 'delete').first();
    expect(row?.entity_id).toBe(t.id);
    expect(row?.user_id).toBe('u2');
    expect(JSON.parse(row?.before_json as string)).toMatchObject({ text: '반지 고르기', dueMonthsBefore: 4, memo: '종로 쪽' });
  });

  it('세션 없이는 401', async () => {
    expect((await app.request('/api/stages/sdm/todos', {}, env)).status).toBe(401);
    expect((await app.request('/api/home', {}, env)).status).toBe(401);
  });
});

describe('홈', () => {
  it('오늘 날짜는 한국 시간 기준이다', async () => {
    const home = await get('/api/home');
    expect(home.today).toBe(kstDate(nowMs()));
    expect(home.today).toBe('2027-01-01');
  });

  it('지금 할 일과 단계별 할 일 수를 준다', async () => {
    await send('PUT', '/api/wedding', {
      periodStart: '2028-01',
      periodEnd: null,
      confirmedDate: null,
      regions: [],
      guestCount: null,
      totalBudgetKrw: null,
      tasteMemo: '',
    });
    const due = await addTodo('venue', { text: '웨딩홀 투어', dueMonthsBefore: 12 }); // 2027-01
    await addTodo('venue', { text: '나중 일', dueMonthsBefore: 2 }); // 2027-11
    const done = await addTodo('venue', { text: '끝낸 일', dueMonthsBefore: 12 });
    await send('PATCH', `/api/todos/${done.id}`, { done: true });

    const home = await get('/api/home');
    expect(home.now).toHaveLength(1);
    expect(home.now[0].stageKey).toBe('venue');
    expect(home.now[0].items).toMatchObject([{ id: due.id, dueMonth: '2027-01', overdue: false }]);

    expect(home.stages).toHaveLength(8);
    const venue = home.stages.find((s: any) => s.key === 'venue');
    expect(venue).toMatchObject({ label: '예식장', status: 'not_started', todoTotal: 3, todoDone: 1 });
    expect(venue.window).toEqual({ from: '2027-01', to: '2027-03', approximate: true });
    expect(home.stages.find((s: any) => s.key === 'sdm')).toMatchObject({ todoTotal: 0, todoDone: 0 });
  });
});
