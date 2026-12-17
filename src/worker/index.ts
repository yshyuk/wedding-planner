import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import type { AppEnv } from './types';
import auth from './routes/auth';
import budget from './routes/budget';
import candidates from './routes/candidates';
import home from './routes/home';
import quotes from './routes/quotes';
import research from './routes/research';
import researcher from './routes/researcher';
import stages from './routes/stages';
import todos from './routes/todos';
import wedding from './routes/wedding';
import { requireResearcher, requireUser } from './auth';
import { nowMs } from './clock';
import { getDb } from './db/client';
import { ensureSeed } from './seed';

export type { AppEnv, Bindings, UserId } from './types';

const app = new Hono<AppEnv>();

// 검색 엔진에 잡히지 않게 모든 응답에 붙인다(정적 자산 응답은 헤더가 잠겨 있어 새로 감싼다)
app.use('*', async (c, next) => {
  await next();
  c.res = new Response(c.res.body, c.res);
  c.res.headers.set('X-Robots-Tag', 'noindex');
});

const api = new Hono<AppEnv>();
// 인증 미들웨어는 다른 라우트보다 먼저 등록해야 적용된다 (/api/auth/*, /api/researcher/* 는 내부에서 통과)
api.use('*', requireUser);
// /api/researcher/* 는 조사 토큰만 받는다(없는 경로도 토큰 없이는 401). 세션 쿠키로는 통과하지 않는다.
api.use('/researcher/*', requireResearcher);
// 쿠키로 인증하는 경로는 다른 사이트에서 보낸 폼 형식 요청(Origin·Sec-Fetch-Site 가 같은 사이트가 아님)을 403 으로 막는다.
// SameSite=Lax 쿠키에 더한 이중 방어. 조사 토큰 경로는 브라우저가 아니라서 검사하지 않는다.
const csrfGuard = csrf();
api.use('*', (c, next) => (c.req.path.startsWith('/api/researcher/') ? next() : csrfGuard(c, next)));
// 결혼 정보 1행과 단계 8행이 없으면 만든다(평소에는 조회 한 번)
api.use('*', async (c, next) => {
  await ensureSeed(getDb(c.env.DB), nowMs());
  return next();
});
api.route('/auth', auth);
api.route('/wedding', wedding);
api.route('/stages', stages);
api.route('/', todos); // /stages/:key/todos, /todos/:id
api.route('/home', home);
api.route('/research', research);
api.route('/researcher', researcher);
api.route('/candidates', candidates);
api.route('/', quotes); // /stages/:key/quotes, /quotes/:id, /quotes/:id/payments, /payments/:id
api.route('/budget', budget);
// 새 라우트는 이 줄 위에 등록한다. 아래 catch-all 은 등록 순서상 뒤에 오는 라우트를 모두 가린다.
// (api.notFound 로는 대신할 수 없다: 바깥 app 의 app.all('*') 가 정적 자산으로 먼저 넘긴다)
// 없는 /api 경로는 정적 자산(SPA 의 index.html)으로 넘기지 않고 JSON 404
api.all('*', (c) => c.json({ error: 'Not Found' }, 404));

api.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  return c.json({ error: 'Internal Server Error' }, 500);
});

app.route('/api', api);

// 그 외 모든 요청은 정적 SPA 자산으로 위임 (vite-plugin이 ASSETS 바인딩 주입)
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
