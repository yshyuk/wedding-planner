import { Hono } from 'hono';
import { and, count, eq, gt, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { clearSession, matchUser, partnerOf, readSession, userName, writeSession } from '../auth';
import { nowMs } from '../clock';
import { getDb } from '../db/client';
import { loginFailures } from '../db/schema';
import type { AppEnv } from '../types';

const app = new Hono<AppEnv>();

// 같은 IP 에서 이 시간 안에 이만큼 틀리면, 맞는 비밀번호도 받지 않는다.
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60_000;
export const LOGIN_MAX_FAILURES = 10;

const loginBody = z.object({
  name: z.string().max(200),
  password: z.string().max(200),
});

app.post('/login', async (c) => {
  if (!c.env.AUTH_SECRET) {
    console.error('AUTH_SECRET is not configured');
    return c.json({ error: 'Auth is not configured' }, 500);
  }

  const db = getDb(c.env.DB);
  const ip = c.req.header('CF-Connecting-IP') ?? 'unknown';
  const now = nowMs();
  const windowStart = now - LOGIN_FAILURE_WINDOW_MS;

  // 비밀번호를 대조하기 전에 이번 시도를 먼저 실패로 적고, 같은 batch(한 트랜잭션)에서 센다.
  // 동시에 온 요청도 차례로 1, 2, 3 … 을 보게 되므로 대조는 창 안에서 최대 LOGIN_MAX_FAILURES 번이다.
  const [, inserted, counted] = await db.batch([
    db.delete(loginFailures).where(lte(loginFailures.at, windowStart)),
    db.insert(loginFailures).values({ ip, at: now }).returning({ rowid: sql<number>`rowid` }),
    db
      .select({ attempts: count() })
      .from(loginFailures)
      .where(and(eq(loginFailures.ip, ip), gt(loginFailures.at, windowStart))),
  ]);
  const rowid = inserted[0].rowid;
  // 이번 시도의 행만 지운다(막힌 시도·성공한 시도는 실패 횟수에 넣지 않는다)
  const forgetThisAttempt = () => db.delete(loginFailures).where(sql`rowid = ${rowid}`);

  if (counted[0].attempts > LOGIN_MAX_FAILURES) {
    await forgetThisAttempt();
    return c.json({ error: 'Too many attempts' }, 429);
  }

  const parsed = loginBody.safeParse(await c.req.json().catch(() => null));
  const user = parsed.success ? await matchUser(parsed.data.name, parsed.data.password, c.env) : null;
  if (!user) {
    return c.json({ error: 'Invalid name or password' }, 401);
  }

  await forgetThisAttempt();
  await writeSession(c, user);
  return c.json({ user: { id: user, name: userName(c.env, user) } });
});

app.get('/me', async (c) => {
  const user = await readSession(c);
  if (!user) return c.json({ error: 'Unauthorized' }, 401);
  const partner = partnerOf(user);
  return c.json({
    user: { id: user, name: userName(c.env, user) },
    partner: { id: partner, name: userName(c.env, partner) },
  });
});

app.post('/logout', (c) => {
  clearSession(c);
  return c.json({ ok: true });
});

export default app;
