import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { getPlatformProxy } from 'wrangler';
import app from '../index';
import type { Bindings, UserId } from '../types';

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, '../../../drizzle');

// 테스트용 비밀값. 실제 값이 아니다.
export const TEST_SECRETS = {
  USER1_NAME: '가',
  USER1_PASSWORD: 'pw-one',
  USER2_NAME: '나',
  USER2_PASSWORD: 'pw-two',
  AUTH_SECRET: crypto.randomUUID(),
  RESEARCHER_TOKEN: 'researcher-token-test',
} as const;

const notFoundAssets = {
  fetch: async () => new Response('Not Found', { status: 404 }),
} as unknown as Fetcher;

async function applyMigrations(db: D1Database) {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    const statements = sql
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) {
      await db.prepare(statement).run();
    }
  }
}

// 메모리 안의 로컬 D1 에 마이그레이션을 적용한 환경. 테스트 파일마다 하나 만들고 끝나면 dispose.
export async function createTestEnv(): Promise<{ env: Bindings; dispose(): Promise<void> }> {
  // envFiles 가 비어 있으면 wrangler 가 .dev.vars 를 읽으므로, 없는 파일 하나를 넘겨 로컬 비밀값을 읽지 않게 한다.
  // 비밀값은 아래 TEST_SECRETS 로 채운다.
  const proxy = await getPlatformProxy<Bindings>({ persist: false, envFiles: ['.env.test-none'] });
  await applyMigrations(proxy.env.DB);
  const env: Bindings = { ...TEST_SECRETS, DB: proxy.env.DB, ASSETS: notFoundAssets };
  return { env, dispose: () => proxy.dispose() };
}

// 모든 앱 테이블을 비운다(마이그레이션 기록·SQLite 내부 테이블 제외).
export async function resetDb(env: Bindings): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'`,
  ).all<{ name: string }>();
  if (results.length === 0) return;
  await env.DB.batch([
    env.DB.prepare('PRAGMA defer_foreign_keys = on'),
    ...results.map((r) => env.DB.prepare(`DELETE FROM "${r.name}"`)),
  ]);
}

// 로그인해서 받은 세션 쿠키("wp_session=...")를 돌려준다.
export async function loginAs(env: Bindings, user: UserId): Promise<string> {
  const credentials =
    user === 'u1'
      ? { name: env.USER1_NAME, password: env.USER1_PASSWORD }
      : { name: env.USER2_NAME, password: env.USER2_PASSWORD };
  const res = await app.request(
    '/api/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials),
    },
    env,
  );
  if (res.status !== 200) throw new Error(`loginAs(${user}) failed: ${res.status}`);
  return (res.headers.get('set-cookie') ?? '').split(';')[0];
}
