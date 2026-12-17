import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import app from './index';
import { parseSessionValue } from './auth';
import { createTestEnv, loginAs, resetDb } from './test/env';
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
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

function login(name: string, password: string, e: Bindings = env, ip?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (ip) headers['CF-Connecting-IP'] = ip;
  return app.request(
    '/api/auth/login',
    { method: 'POST', headers, body: JSON.stringify({ name, password }) },
    e,
  );
}

describe('로그인', () => {
  it('두 계정 모두 로그인되고 me가 나와 상대를 준다', async () => {
    const cookie = await loginAs(env, 'u1');
    const me = await (await app.request('/api/auth/me', { headers: { cookie } }, env)).json();
    expect(me).toEqual({ user: { id: 'u1', name: '가' }, partner: { id: 'u2', name: '나' } });

    const cookie2 = await loginAs(env, 'u2');
    const me2 = await (await app.request('/api/auth/me', { headers: { cookie: cookie2 } }, env)).json();
    expect(me2).toEqual({ user: { id: 'u2', name: '나' }, partner: { id: 'u1', name: '가' } });
  });

  it('로그인 응답은 사용자를 주고, 쿠키는 HttpOnly·Secure·SameSite=Lax·180일', async () => {
    const res = await login('나', 'pw-two');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: { id: 'u2', name: '나' } });
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('wp_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain(`Max-Age=${60 * 60 * 24 * 180}`);
  });

  it('틀린 비밀번호는 401, 세션 없는 API는 401', async () => {
    expect((await login('가', 'nope')).status).toBe(401);
    expect((await app.request('/api/auth/me', {}, env)).status).toBe(401);
  });

  it('이름과 비밀번호가 서로 다른 계정이면 401', async () => {
    expect((await login('가', 'pw-two')).status).toBe(401);
  });

  it('비밀값이 비어 있으면 빈 비밀번호로도 로그인되지 않는다', async () => {
    expect((await login('가', '', { ...env, USER1_PASSWORD: '' })).status).toBe(401);
  });

  it('같은 IP에서 15분 안에 10번 틀리면 맞는 비밀번호도 429, 15분 뒤에는 된다', async () => {
    vi.setSystemTime(T0);
    for (let i = 0; i < 10; i++) await login('가', 'nope', env, '203.0.113.9');
    expect((await login('가', 'pw-one', env, '203.0.113.9')).status).toBe(429);
    expect((await login('가', 'pw-one', env, '203.0.113.10')).status).toBe(200);
    vi.setSystemTime(T0 + 15 * 60_000 + 1);
    expect((await login('가', 'pw-one', env, '203.0.113.9')).status).toBe(200);
  });

  it('한 IP 가 한꺼번에 보낸 요청도 15분에 10번까지만 비밀번호를 대조한다', async () => {
    vi.setSystemTime(T0);
    const results = await Promise.all(
      Array.from({ length: 25 }, () => login('가', 'nope', env, '203.0.113.20')),
    );
    const statuses = results.map((r) => r.status);
    // 401 은 비밀번호를 대조한 요청, 429 는 대조하지 않고 막은 요청
    expect(statuses.filter((s) => s === 401)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(15);
    expect((await login('가', 'pw-one', env, '203.0.113.20')).status).toBe(429);
  });

  it('성공한 로그인은 실패 횟수에 들지 않는다', async () => {
    vi.setSystemTime(T0);
    for (let i = 0; i < 9; i++) await login('가', 'nope', env, '203.0.113.30');
    for (let i = 0; i < 3; i++) expect((await login('가', 'pw-one', env, '203.0.113.30')).status).toBe(200);
    expect((await login('가', 'nope', env, '203.0.113.30')).status).toBe(401);
    expect((await login('가', 'pw-one', env, '203.0.113.30')).status).toBe(429);
  });

  it('만료된 세션 값은 거부한다', () => {
    expect(parseSessionValue('u1.1000', 1000)).toBeNull();
    expect(parseSessionValue('u3.2000', 1000)).toBeNull();
    expect(parseSessionValue('u1.2000', 1000)).toBe('u1');
  });

  it('위조된 쿠키와 AUTH_SECRET 이 바뀐 뒤의 쿠키는 401', async () => {
    const forged = await app.request('/api/auth/me', { headers: { cookie: 'wp_session=u1.9999999999.forged' } }, env);
    expect(forged.status).toBe(401);
    const cookie = await loginAs(env, 'u1');
    const rotated = await app.request(
      '/api/auth/me',
      { headers: { cookie } },
      { ...env, AUTH_SECRET: crypto.randomUUID() },
    );
    expect(rotated.status).toBe(401);
  });

  it('로그아웃하면 쿠키를 지운다', async () => {
    const res = await app.request('/api/auth/logout', { method: 'POST', headers: { origin: 'http://localhost' } }, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie') ?? '').toMatch(/wp_session=;.*Max-Age=0/);
  });
});

describe('API 보호', () => {
  it('세션 없이 다른 /api 경로는 401, 로그인하면 미들웨어를 지난다', async () => {
    expect((await app.request('/api/anything', {}, env)).status).toBe(401);
    const cookie = await loginAs(env, 'u1');
    // 없는 경로 → 미들웨어 통과 후 정적 자산(SPA index.html)으로 넘기지 않고 JSON 404
    const assetsHit = vi.fn(async () => new Response('<!doctype html>', { status: 200 }));
    const withSpa = { ...env, ASSETS: { fetch: assetsHit } as unknown as Fetcher };
    const res = await app.request('/api/anything', { headers: { cookie } }, withSpa);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not Found' });
    expect(assetsHit).not.toHaveBeenCalled();
  });

  it('/api/researcher/* 는 세션 대신 조사 토큰을 본다', async () => {
    expect((await app.request('/api/researcher/anything', {}, env)).status).toBe(401);
    const bearer = { headers: { authorization: `Bearer ${env.RESEARCHER_TOKEN}` } };
    expect((await app.request('/api/researcher/anything', bearer, env)).status).toBe(404);
  });

  it('다른 사이트에서 폼으로 보낸 요청은 403, 같은 사이트의 JSON 요청은 통과한다', async () => {
    const cookie = await loginAs(env, 'u1');
    const form = (headers: Record<string, string>) =>
      app.request(
        '/api/stages/sdm/todos',
        { method: 'POST', headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: 'text=x' },
        env,
      );
    expect((await form({ origin: 'https://evil.example' })).status).toBe(403);
    expect((await form({ 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await form({})).status).toBe(403);
    const loginForm = await app.request(
      '/api/auth/login',
      { method: 'POST', headers: { 'Content-Type': 'text/plain', origin: 'https://evil.example' }, body: '{"name":"가","password":"pw-one"}' },
      env,
    );
    expect(loginForm.status).toBe(403);
    const todos = await env.DB.prepare('select count(*) as n from todos where text = ?').bind('x').first<{ n: number }>();
    expect(todos!.n).toBe(0);

    const json = await app.request(
      '/api/stages/sdm/todos',
      { method: 'POST', headers: { cookie, 'Content-Type': 'application/json', origin: 'http://localhost', 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ text: '같은 사이트' }) },
      env,
    );
    expect(json.status).toBe(201);
    const del = await app.request(`/api/todos/${((await json.json()) as { id: string }).id}`, { method: 'DELETE', headers: { cookie, 'sec-fetch-site': 'same-origin' } }, env);
    expect(del.status).toBe(204);
  });

  it('조사 토큰 경로에는 CSRF 검사를 하지 않는다(브라우저가 아닌 조사 프로그램)', async () => {
    const res = await app.request(
      '/api/researcher/claim',
      { method: 'POST', headers: { authorization: `Bearer ${env.RESEARCHER_TOKEN}`, 'Content-Type': 'text/plain' } },
      env,
    );
    expect(res.status).toBe(200);
  });

  it('모든 응답에 X-Robots-Tag: noindex', async () => {
    expect((await app.request('/', {}, env)).headers.get('x-robots-tag')).toBe('noindex');
    expect((await app.request('/api/auth/me', {}, env)).headers.get('x-robots-tag')).toBe('noindex');
  });
});
