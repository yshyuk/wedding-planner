import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../index';
import { getDb } from '../db/client';
import { ensureSeed } from '../seed';
import { createTestEnv, loginAs, resetDb } from '../test/env';
import type { Bindings, UserId } from '../types';

let env: Bindings;
let dispose: () => Promise<void>;
const cookies: Partial<Record<UserId, string>> = {};

const T0 = Date.UTC(2027, 0, 10, 3, 0, 0);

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
});
afterEach(() => {
  vi.useRealTimers();
});

async function get(path: string, user: UserId = 'u1'): Promise<any> {
  const res = await app.request(path, { headers: { cookie: cookies[user]! } }, env);
  expect(res.status).toBe(200);
  return res.json();
}

function send(method: string, path: string, body: unknown, user: UserId = 'u1') {
  return app.request(
    path,
    {
      method,
      headers: { cookie: cookies[user]!, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    env,
  );
}
const put = (path: string, body: unknown, user: UserId = 'u1') => send('PUT', path, body, user);
const patch = (path: string, body: unknown, user: UserId = 'u1') => send('PATCH', path, body, user);

const valid = {
  periodStart: '2028-01',
  periodEnd: '2028-03',
  confirmedDate: null,
  regions: ['seoul'],
  guestCount: 300,
  totalBudgetKrw: null,
  tasteMemo: '야외 예식이 좋다',
};

describe('결혼 정보', () => {
  it('아무것도 넣지 않아도 결혼 정보와 단계 8개가 나온다', async () => {
    const w = await get('/api/wedding');
    expect(w).toMatchObject({ periodStart: null, confirmedDate: null, regions: [], guestCount: null, totalBudgetKrw: null, tasteMemo: '' });
    const stages = await get('/api/stages');
    expect(stages).toHaveLength(8);
    expect(stages.every((s: any) => s.window === null && s.status === 'not_started')).toBe(true);
  });

  it('목록에 없는 지역, 뒤집힌 기간, 0명은 400', async () => {
    expect((await put('/api/wedding', { ...valid, regions: ['서울 어딘가'] })).status).toBe(400);
    expect((await put('/api/wedding', { ...valid, periodStart: '2028-03', periodEnd: '2028-01' })).status).toBe(400);
    expect((await put('/api/wedding', { ...valid, guestCount: 0 })).status).toBe(400);
  });

  it('형식이 틀린 값과 빠진 키도 400', async () => {
    expect((await put('/api/wedding', { ...valid, guestCount: 2001 })).status).toBe(400);
    expect((await put('/api/wedding', { ...valid, guestCount: 10.5 })).status).toBe(400);
    expect((await put('/api/wedding', { ...valid, totalBudgetKrw: -1 })).status).toBe(400);
    expect((await put('/api/wedding', { ...valid, totalBudgetKrw: 100_000_000_001 })).status).toBe(400);
    expect((await put('/api/wedding', { ...valid, totalBudgetKrw: 100_000_000_000 })).status).toBe(200);
    expect((await put('/api/wedding', { ...valid, periodStart: '2028-13' })).status).toBe(400);
    expect((await put('/api/wedding', { ...valid, periodStart: null })).status).toBe(400); // 끝만 있는 기간
    expect((await put('/api/wedding', { ...valid, confirmedDate: '2028-02-30' })).status).toBe(400);
    const { tasteMemo: _omit, ...missing } = valid;
    expect((await put('/api/wedding', missing)).status).toBe(400);
    expect((await put('/api/wedding', 'not json')).status).toBe(400);
  });

  it('저장하면 고친 사람이 남고 이력에 바꾸기 전 값이 쌓인다', async () => {
    expect((await put('/api/wedding', valid, 'u2')).status).toBe(200);
    expect((await get('/api/wedding')).updatedBy).toBe('u2');
    const log = await env.DB.prepare('select * from change_log where entity = ?').bind('wedding').all();
    expect(log.results).toHaveLength(1);
    expect(JSON.parse(log.results[0].before_json as string).guestCount).toBeNull();
    expect(log.results[0].user_id).toBe('u2');
  });

  it('전체 교체로 저장하고 그대로 돌려준다', async () => {
    const body = { ...valid, confirmedDate: '2028-02-19', regions: ['seoul/mapo', 'gyeonggi'], totalBudgetKrw: 30_000_000 };
    const res = await put('/api/wedding', body);
    expect(await res.json()).toEqual({ ...body, updatedBy: 'u1', updatedAt: T0 });
    expect(await get('/api/wedding')).toEqual({ ...body, updatedBy: 'u1', updatedAt: T0 });
  });
});

describe('단계', () => {
  it('희망 시기를 넣으면 권장 시기가 대략으로, 날짜를 확정하면 그 달 기준으로 나온다', async () => {
    await put('/api/wedding', valid);
    let venue = (await get('/api/stages')).find((s: any) => s.key === 'venue');
    expect(venue).toMatchObject({
      label: '예식장',
      research: true,
      checklistOnly: false,
      window: { from: '2027-01', to: '2027-03', approximate: true },
    });
    await put('/api/wedding', { ...valid, confirmedDate: '2028-02-19' });
    venue = (await get('/api/stages')).find((s: any) => s.key === 'venue');
    expect(venue.window).toEqual({ from: '2027-02', to: '2027-04', approximate: false });
  });

  it('상태·예산을 바꾸면 고친 사람과 이력이 남는다', async () => {
    const res = await patch('/api/stages/sdm', { status: 'in_progress', budgetKrw: 5_000_000 }, 'u2');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ key: 'sdm', status: 'in_progress', budgetKrw: 5_000_000, updatedBy: 'u2', updatedAt: T0 });
    const sdm = (await get('/api/stages')).find((s: any) => s.key === 'sdm');
    expect(sdm).toMatchObject({ status: 'in_progress', budgetKrw: 5_000_000, updatedBy: 'u2' });

    await patch('/api/stages/sdm', { budgetKrw: null });
    const log = await env.DB.prepare('select * from change_log where entity = ? order by id').bind('stage').all();
    expect(log.results).toHaveLength(2);
    expect(log.results[0].entity_id).toBe('sdm');
    expect(JSON.parse(log.results[0].before_json as string)).toMatchObject({ status: 'not_started', budgetKrw: null });
    expect(JSON.parse(log.results[1].before_json as string)).toMatchObject({ status: 'in_progress', budgetKrw: 5_000_000 });
  });

  it('없는 단계는 404, 틀린 값·빈 변경은 400', async () => {
    expect((await patch('/api/stages/nope', { status: 'done' })).status).toBe(404);
    expect((await patch('/api/stages/sdm', { status: 'finished' })).status).toBe(400);
    expect((await patch('/api/stages/sdm', { budgetKrw: -5 })).status).toBe(400);
    expect((await patch('/api/stages/sdm', { budgetKrw: 100_000_000_001 })).status).toBe(400);
    expect((await patch('/api/stages/sdm', { budgetKrw: 100_000_000_000 })).status).toBe(200);
    expect((await patch('/api/stages/sdm', {})).status).toBe(400);
  });

  it('세션 없이는 401', async () => {
    expect((await app.request('/api/wedding', {}, env)).status).toBe(401);
    expect((await app.request('/api/stages', {}, env)).status).toBe(401);
  });
});

describe('변경과 이력은 함께 커밋된다', () => {
  // 이력 행 넣기를 일부러 실패시켜, 변경도 함께 되돌려지는지 본다
  async function withFailingChangeLog(fn: () => Promise<void>) {
    await env.DB.prepare(
      `CREATE TRIGGER fail_change_log BEFORE INSERT ON change_log BEGIN SELECT RAISE(ABORT, 'fail'); END`,
    ).run();
    const mute = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await fn();
    } finally {
      mute.mockRestore();
      await env.DB.prepare('DROP TRIGGER fail_change_log').run();
    }
  }

  it('이력을 못 남기면 결혼 정보도 바뀌지 않는다', async () => {
    await get('/api/wedding'); // 시드
    await withFailingChangeLog(async () => {
      expect((await put('/api/wedding', valid)).status).toBe(500);
    });
    expect((await get('/api/wedding')).guestCount).toBeNull();
  });

  it('이력을 못 남기면 단계도 바뀌지 않는다', async () => {
    await get('/api/stages');
    await withFailingChangeLog(async () => {
      expect((await patch('/api/stages/sdm', { status: 'done' })).status).toBe(500);
    });
    expect((await get('/api/stages')).find((s: any) => s.key === 'sdm').status).toBe('not_started');
  });
});

describe('ensureSeed', () => {
  it('동시에 불려도 단계와 결혼 정보가 한 벌만 생긴다', async () => {
    const db = getDb(env.DB);
    await Promise.all([ensureSeed(db, T0), ensureSeed(db, T0), ensureSeed(db, T0)]);
    const stages = await env.DB.prepare('select count(*) as n from stages').first<{ n: number }>();
    const wedding = await env.DB.prepare('select count(*) as n from wedding').first<{ n: number }>();
    expect(stages?.n).toBe(8);
    expect(wedding?.n).toBe(1);
  });

  it('이미 있는 단계의 값은 건드리지 않는다', async () => {
    await patch('/api/stages/venue', { status: 'done' });
    await ensureSeed(getDb(env.DB), T0 + 1000);
    expect((await get('/api/stages')).find((s: any) => s.key === 'venue').status).toBe('done');
  });
});
