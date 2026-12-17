// 조사 프로그램 전용 API. 인증은 index.ts 에서 /researcher/* 전체에 requireResearcher 를 건다.
// 응답에는 조사 입력의 일곱 키와 시도 정보만 있다. 요청 메모·결혼 정보·견적은 내주지 않는다.
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { nowMs } from '../clock';
import { getDb } from '../db/client';
import { claimNext, completeAttempt, FAIL_DETAIL_MAX, FAIL_REASONS, failAttempt } from '../research/attempts';
import type { AppEnv } from '../types';

const app = new Hono<AppEnv>();

export const RESULT_BODY_MAX_BYTES = 1024 * 1024;

const limitBody = bodyLimit({
  maxSize: RESULT_BODY_MAX_BYTES,
  onError: (c) => c.json({ error: 'payload_too_large' }, 413),
});

app.post('/claim', async (c) => {
  const job = await claimNext(getDb(c.env.DB), nowMs());
  return c.json({ job });
});

const completeBody = z.object({
  result: z.unknown(),
  model: z.string().min(1).max(200),
});

app.post('/attempts/:id/complete', limitBody, async (c) => {
  const parsed = completeBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_body', issues: parsed.error.issues }, 400);

  const r = await completeAttempt(getDb(c.env.DB), c.req.param('id'), parsed.data, nowMs());
  switch (r.status) {
    case 'accepted':
      return c.json({ ok: true });
    case 'stale':
      return c.json({ error: 'stale_attempt' }, 409);
    case 'invalid':
      return c.json({ error: 'invalid_result', issues: r.issues, retry: r.retry }, 422);
    case 'no_candidates':
      return c.json({ error: 'no_candidates' }, 422);
    case 'not_found':
      return c.json({ error: 'Not Found' }, 404);
  }
});

const failBody = z.object({
  reason: z.enum(FAIL_REASONS),
  // 정해진 진단값 꼴(src/shared/research/failDetail.ts)만 저장하고, 그 밖의 글은 failAttempt 가 버린다.
  detail: z.string().transform((s) => s.slice(0, FAIL_DETAIL_MAX)),
  model: z.string().max(200).nullable(),
});

app.post('/attempts/:id/fail', limitBody, async (c) => {
  const parsed = failBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_body', issues: parsed.error.issues }, 400);

  const r = await failAttempt(getDb(c.env.DB), c.req.param('id'), parsed.data, nowMs());
  switch (r.status) {
    case 'recorded':
      return c.json({ retry: r.retry });
    case 'stale':
      return c.json({ error: 'stale_attempt' }, 409);
    case 'not_found':
      return c.json({ error: 'Not Found' }, 404);
  }
});

export default app;
