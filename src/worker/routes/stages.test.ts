import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUDGET_SHARE, suggestAllocation } from '../../shared/stages.ts';
import { GUIDES } from '../content/guides';
import app from '../index';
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

async function changeLog(): Promise<any[]> {
  const { results } = await env.DB.prepare('SELECT * FROM change_log ORDER BY id').all();
  return results;
}

const { todos: _venueTodos, ...venueGuide } = GUIDES.venue;

describe('단계 안내', () => {
  it('GET /api/stages 에 안내가 붙는다', async () => {
    const stages = await get('/api/stages');
    const venue = stages.find((s: any) => s.key === 'venue');
    expect(venue.guide).toEqual(venueGuide);
    expect(stages.every((s: any) => s.guide && Array.isArray(s.guide.sources))).toBe(true);
  });

  it('PUT 으로 안내 전체를 바꾸고 이력에 바꾸기 전 안내를 남긴다', async () => {
    await get('/api/stages');
    const next = { ...venueGuide, costRange: '우리 견적 기준으로 고침', questions: ['주차는 몇 대?'] };
    const res = await send('PUT', '/api/stages/venue/guide', next, 'u2');
    expect(res.status).toBe(200);
    const view = await res.json();
    expect(view).toMatchObject({ key: 'venue', guide: next, updatedBy: 'u2', updatedAt: T0 });

    const stages = await get('/api/stages');
    expect(stages.find((s: any) => s.key === 'venue').guide).toEqual(next);

    const log = await changeLog();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ entity: 'stage_guide', entity_id: 'venue', action: 'update', user_id: 'u2' });
    expect(JSON.parse(log[0].before_json)).toEqual(venueGuide);
  });

  it('형식이 틀린 안내는 400, 없는 단계는 404', async () => {
    expect((await send('PUT', '/api/stages/venue/guide', { ...venueGuide, sources: [{ title: 'x', url: 'javascript:alert(1)' }] })).status).toBe(400);
    expect((await send('PUT', '/api/stages/venue/guide', { ...venueGuide, writtenAt: '2026/12/11' })).status).toBe(400);
    const { cautions: _c, ...missing } = venueGuide;
    expect((await send('PUT', '/api/stages/venue/guide', missing)).status).toBe(400);
    expect((await send('PUT', '/api/stages/nope/guide', venueGuide)).status).toBe(404);
    expect(await changeLog()).toHaveLength(0);
  });
});

describe('예산 나누기 제안', () => {
  it('전체 예산이 없으면 400', async () => {
    const res = await send('POST', '/api/stages/suggest-budget');
    expect(res.status).toBe(400);
  });

  it('예산이 비어 있는 단계만 채우고, 채운 단계마다 이력을 남긴다', async () => {
    const put = await send('PUT', '/api/wedding', {
      periodStart: '2028-01', periodEnd: null, confirmedDate: null, regions: ['seoul'],
      guestCount: 200, totalBudgetKrw: 50_000_000, tasteMemo: '',
    });
    expect(put.status).toBe(200);
    expect((await send('PATCH', '/api/stages/honeymoon', { budgetKrw: 7_000_000 })).status).toBe(200);
    const logBefore = (await changeLog()).length;

    vi.setSystemTime(T0 + 1000);
    const res = await send('POST', '/api/stages/suggest-budget', undefined, 'u2');
    expect(res.status).toBe(200);
    const views: any[] = await res.json();
    const alloc = suggestAllocation(50_000_000);
    for (const v of views) {
      if (v.key === 'honeymoon') {
        expect(v).toMatchObject({ budgetKrw: 7_000_000, updatedBy: 'u1' });
      } else {
        expect(v).toMatchObject({ budgetKrw: alloc[v.key as keyof typeof BUDGET_SHARE], updatedBy: 'u2', updatedAt: T0 + 1000 });
      }
    }
    const log = (await changeLog()).slice(logBefore);
    expect(log).toHaveLength(7);
    expect(log.every((l) => l.entity === 'stage' && l.user_id === 'u2' && l.action === 'update')).toBe(true);
    expect(log.map((l) => l.entity_id)).not.toContain('honeymoon');
    expect(JSON.parse(log[0].before_json)).toMatchObject({ budgetKrw: null });
    expect(JSON.parse(log[0].before_json)).not.toHaveProperty('guideJson');

    // 다시 부르면 채울 단계가 없어 바뀌는 것도 이력도 없다
    const again = await send('POST', '/api/stages/suggest-budget');
    expect(again.status).toBe(200);
    expect((await changeLog()).length).toBe(logBefore + 7);
  });
});
