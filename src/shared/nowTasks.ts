// 단계별 할 일과 홈 화면의 "지금 할 일". Node 가 직접 실행하므로 타입만 지우면 되는 문법만 쓴다.
import { STAGES, type StageKey, type StageStatus, type StageView, type WeddingInfo } from './stages.ts';
import { addMonths, compareMonth } from './time.ts';
import type { UserId } from './types.ts';

export const TODO_ASSIGNEES = ['u1', 'u2', 'both'] as const;
export type TodoAssignee = (typeof TODO_ASSIGNEES)[number];

export type Todo = {
  id: string;
  stageKey: StageKey;
  text: string;
  dueMonthsBefore: number | null; // 기준 월 몇 개월 전까지 할 일인지. null 이면 시기 없음
  done: boolean;
  assignee: TodoAssignee | null;
  memo: string;
  sort: number; // 단계 안 순서(작을수록 앞)
  updatedBy: UserId | null;
  updatedAt: number;
};

export type NowTask = Todo & { dueMonth: string | null; overdue: boolean };
export type NowTaskGroup = { stageKey: StageKey; items: NowTask[] };

// 기준 월: 확정일이 있으면 그 달, 없으면 희망 시기의 시작 월(recommendedWindow 와 같은 규칙)
function baseMonth(w: Pick<WeddingInfo, 'periodStart' | 'confirmedDate'>): string | null {
  return w.confirmedDate ? w.confirmedDate.slice(0, 7) : w.periodStart;
}

// (1) 진행 중 단계의 미완료 할 일 전부
// (2) 다른 단계의 미완료 할 일 가운데 기준 월 - dueMonthsBefore 가 todayMonth 의 다음 달 이하인 것
// (3) 기준 월이 없으면 (2) 대신 순서상 완료되지 않은 첫 단계의 미완료 할 일
// 결과는 STAGES 순서, 단계 안에서는 sort 순서. 고를 할 일이 없는 단계는 빠진다.
export function pickNowTasks(a: {
  stages: { key: StageKey; status: StageStatus }[];
  todos: Todo[];
  wedding: Pick<WeddingInfo, 'periodStart' | 'confirmedDate'>;
  todayMonth: string;
}): NowTaskGroup[] {
  const base = baseMonth(a.wedding);
  const statusOf = new Map(a.stages.map((s) => [s.key, s.status]));
  const horizon = addMonths(a.todayMonth, 1);
  const firstOpenStage = STAGES.find((s) => statusOf.get(s.key) !== 'done')?.key;

  const groups: NowTaskGroup[] = [];
  for (const def of STAGES) {
    const inProgress = statusOf.get(def.key) === 'in_progress';
    const items: NowTask[] = [];
    for (const t of a.todos) {
      if (t.stageKey !== def.key || t.done) continue;
      const dueMonth = base !== null && t.dueMonthsBefore !== null ? addMonths(base, -t.dueMonthsBefore) : null;
      // (1) 은 언제나, (3) 은 기준 월이 없을 때 (2) 를 대신한다
      const picked =
        inProgress ||
        (base === null ? def.key === firstOpenStage : dueMonth !== null && compareMonth(dueMonth, horizon) <= 0);
      if (!picked) continue;
      items.push({ ...t, dueMonth, overdue: dueMonth !== null && compareMonth(dueMonth, a.todayMonth) < 0 });
    }
    if (items.length === 0) continue;
    items.sort((x, y) => x.sort - y.sort);
    groups.push({ stageKey: def.key, items });
  }
  return groups;
}

// GET /api/home 응답
export type HomeView = {
  today: string; // 'YYYY-MM-DD' (KST)
  now: NowTaskGroup[];
  stages: (StageView & { todoTotal: number; todoDone: number })[];
};
