import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie';
import { USER_IDS } from '../shared/types.ts';
import { nowMs } from './clock';
import type { AppEnv, Bindings, UserId } from './types';

// 세션 쿠키: 값은 "<userId>.<만료 epoch초>", HMAC 서명은 hono signed cookie 가 처리한다.
// 만료는 Max-Age(클라이언트 제어)만 믿지 않고 값 안의 exp 로 서버에서 다시 검증한다.
export const SESSION_COOKIE = 'wp_session';
export const SESSION_TTL_SEC = 60 * 60 * 24 * 180;

export function parseSessionValue(value: string, nowSec: number): UserId | null {
  const [user, expRaw, ...rest] = value.split('.');
  if (rest.length > 0) return null;
  const exp = Number(expRaw);
  if (!USER_IDS.includes(user as UserId)) return null;
  if (!Number.isFinite(exp) || exp <= nowSec) return null;
  return user as UserId;
}

export async function readSession(c: Context<AppEnv>): Promise<UserId | null> {
  const secret = c.env.AUTH_SECRET;
  if (!secret) return null;
  const value = await getSignedCookie(c, secret, SESSION_COOKIE);
  if (!value) return null;
  return parseSessionValue(value, Math.floor(nowMs() / 1000));
}

export async function writeSession(c: Context<AppEnv>, user: UserId) {
  const exp = Math.floor(nowMs() / 1000) + SESSION_TTL_SEC;
  await setSignedCookie(c, SESSION_COOKIE, `${user}.${exp}`, c.env.AUTH_SECRET, {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: SESSION_TTL_SEC,
  });
}

export function clearSession(c: Context<AppEnv>) {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

// 해시 후 고정 길이 비교 → 길이·내용 모두 타이밍으로 새지 않음
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < ha.length; i++) diff |= ha[i] ^ hb[i];
  return diff === 0;
}

type Account = { id: UserId; name: string; password: string };

function accounts(env: Bindings): Account[] {
  return [
    { id: 'u1', name: env.USER1_NAME, password: env.USER1_PASSWORD },
    { id: 'u2', name: env.USER2_NAME, password: env.USER2_PASSWORD },
  ];
}

export function userName(env: Bindings, id: UserId): string {
  return id === 'u1' ? env.USER1_NAME : env.USER2_NAME;
}

export function partnerOf(id: UserId): UserId {
  return id === 'u1' ? 'u2' : 'u1';
}

// 이름과 비밀번호가 모두 같은 계정. 비밀값이 비어 있는 계정은 절대 매칭하지 않는다.
export async function matchUser(name: string, password: string, env: Bindings): Promise<UserId | null> {
  if (!name || !password) return null;
  for (const account of accounts(env)) {
    if (!account.name || !account.password) continue;
    const [nameOk, passwordOk] = await Promise.all([
      safeEqual(name, account.name),
      safeEqual(password, account.password),
    ]);
    if (nameOk && passwordOk) return account.id;
  }
  return null;
}

// /api/auth/*, /api/researcher/* 를 뺀 모든 API: 세션이 없으면 401
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.path.startsWith('/api/auth/') || c.req.path.startsWith('/api/researcher/')) return next();

  const user = await readSession(c);
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  c.set('user', user);
  return next();
};

// /api/researcher/* 전용: Authorization: Bearer <RESEARCHER_TOKEN>. 세션 쿠키는 보지 않는다.
// 비밀값이 비어 있으면 어떤 토큰도 통과하지 않는다.
export const requireResearcher: MiddlewareHandler<AppEnv> = async (c, next) => {
  const expected = c.env.RESEARCHER_TOKEN;
  const header = c.req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
  if (!expected || !token || !(await safeEqual(token, expected))) return c.json({ error: 'Unauthorized' }, 401);
  return next();
};
