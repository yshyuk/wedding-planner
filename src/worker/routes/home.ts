import { Hono } from 'hono';
import { type HomeView, pickNowTasks } from '../../shared/nowTasks.ts';
import { kstDate, kstMonth } from '../../shared/time.ts';
import { nowMs } from '../clock';
import { getDb } from '../db/client';
import type { AppEnv } from '../types';
import { listStageViews } from './stages';
import { listTodos } from './todos';
import { readWedding } from './wedding';

const app = new Hono<AppEnv>();

// 홈 화면: 오늘 날짜(KST), 지금 할 일, 단계별 상태와 할 일 수
app.get('/', async (c) => {
  const db = getDb(c.env.DB);
  const now = nowMs();
  const wedding = await readWedding(db);
  const [stageViews, todoList] = await Promise.all([listStageViews(db, wedding), listTodos(db)]);

  const body: HomeView = {
    today: kstDate(now),
    now: pickNowTasks({ stages: stageViews, todos: todoList, wedding, todayMonth: kstMonth(now) }),
    stages: stageViews.map((s) => {
      const mine = todoList.filter((t) => t.stageKey === s.key);
      return { ...s, todoTotal: mine.length, todoDone: mine.filter((t) => t.done).length };
    }),
  };
  return c.json(body);
});

export default app;
