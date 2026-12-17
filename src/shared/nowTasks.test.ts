import { describe, expect, it } from 'vitest';
import { pickNowTasks, type Todo } from './nowTasks.ts';
import { STAGES, type StageKey, type StageStatus } from './stages.ts';

function todo(id: string, stageKey: StageKey, over: Partial<Todo> = {}): Todo {
  return {
    id,
    stageKey,
    text: id,
    dueMonthsBefore: null,
    done: false,
    assignee: null,
    memo: '',
    sort: 0,
    updatedBy: null,
    updatedAt: 0,
    ...over,
  };
}

function stagesWith(statuses: Partial<Record<StageKey, StageStatus>> = {}) {
  return STAGES.map((s) => ({ key: s.key, status: statuses[s.key] ?? ('not_started' as const) }));
}

const base2028 = { periodStart: '2028-01', confirmedDate: null };

describe('지금 할 일', () => {
  it('날짜가 없으면 첫 미완료 단계(상견례)의 할 일만 나온다', () => {
    const result = pickNowTasks({
      stages: stagesWith(),
      todos: [todo('m1', 'meeting', { dueMonthsBefore: 12 }), todo('v1', 'venue', { dueMonthsBefore: 12 })],
      wedding: { periodStart: null, confirmedDate: null },
      todayMonth: '2026-12',
    });
    expect(result).toHaveLength(1);
    expect(result[0].stageKey).toBe('meeting');
    expect(result[0].items.map((t) => t.id)).toEqual(['m1']);
    expect(result[0].items[0].dueMonth).toBeNull();
    expect(result[0].items[0].overdue).toBe(false);
  });

  it('날짜가 없으면 완료한 단계를 건너뛰고 다음 단계를 고른다', () => {
    const result = pickNowTasks({
      stages: stagesWith({ meeting: 'done' }),
      todos: [todo('m1', 'meeting'), todo('v1', 'venue')],
      wedding: { periodStart: null, confirmedDate: null },
      todayMonth: '2026-12',
    });
    expect(result.map((g) => g.stageKey)).toEqual(['venue']);
  });

  it('날짜가 없어도 진행 중 단계의 할 일은 나온다', () => {
    const result = pickNowTasks({
      stages: stagesWith({ venue: 'in_progress' }),
      todos: [todo('m1', 'meeting'), todo('v1', 'venue', { dueMonthsBefore: 12 })],
      wedding: { periodStart: null, confirmedDate: null },
      todayMonth: '2026-12',
    });
    expect(result.map((g) => [g.stageKey, g.items.map((t) => t.id)])).toEqual([
      ['meeting', ['m1']],
      ['venue', ['v1']],
    ]);
    expect(result[1].items[0]).toMatchObject({ dueMonth: null, overdue: false });
  });

  it('진행 중 단계의 할 일은 시기와 상관없이 나온다', () => {
    const result = pickNowTasks({
      stages: stagesWith({ venue: 'in_progress' }),
      todos: [todo('v1', 'venue', { dueMonthsBefore: 1 }), todo('v2', 'venue')],
      wedding: base2028,
      todayMonth: '2026-12',
    });
    expect(result).toHaveLength(1);
    expect(result[0].stageKey).toBe('venue');
    expect(result[0].items.map((t) => [t.id, t.dueMonth, t.overdue])).toEqual([
      ['v1', '2027-12', false],
      ['v2', null, false],
    ]);
  });

  it('임박한 할 일은 다음 달까지 포함하고 지난 것은 overdue다', () => {
    const result = pickNowTasks({
      stages: stagesWith(),
      todos: [
        todo('next', 'sdm', { dueMonthsBefore: 11 }), // 2027-02
        todo('past', 'sdm', { dueMonthsBefore: 13 }), // 2026-12
        todo('later', 'sdm', { dueMonthsBefore: 10 }), // 2027-03
      ],
      wedding: base2028,
      todayMonth: '2027-01',
    });
    const items = result.flatMap((g) => g.items);
    expect(items.map((t) => t.id).sort()).toEqual(['next', 'past']);
    expect(items.find((t) => t.id === 'next')).toMatchObject({ dueMonth: '2027-02', overdue: false });
    expect(items.find((t) => t.id === 'past')).toMatchObject({ dueMonth: '2026-12', overdue: true });
  });

  it('확정일이 있으면 그 달이 기준 월이다', () => {
    const result = pickNowTasks({
      stages: stagesWith(),
      todos: [todo('g1', 'gifts', { dueMonthsBefore: 2 })], // 2028-03 - 2 = 2028-01
      wedding: { periodStart: '2027-06', confirmedDate: '2028-03-18' },
      todayMonth: '2027-12',
    });
    expect(result.flatMap((g) => g.items)).toMatchObject([{ id: 'g1', dueMonth: '2028-01', overdue: false }]);
  });

  it('완료한 할 일은 나오지 않는다', () => {
    const result = pickNowTasks({
      stages: stagesWith({ venue: 'in_progress' }),
      todos: [
        todo('v-done', 'venue', { done: true }),
        todo('s-done', 'sdm', { dueMonthsBefore: 13, done: true }),
        todo('m-done', 'meeting', { done: true }),
      ],
      wedding: base2028,
      todayMonth: '2027-01',
    });
    expect(result).toEqual([]);
  });

  it('결과는 단계 순서, 단계 안에서는 sort 순서다', () => {
    const result = pickNowTasks({
      stages: stagesWith({ home: 'in_progress', meeting: 'in_progress' }),
      todos: [
        todo('h2', 'home', { sort: 2 }),
        todo('h1', 'home', { sort: 1 }),
        todo('m1', 'meeting', { sort: 0 }),
      ],
      wedding: base2028,
      todayMonth: '2027-01',
    });
    expect(result.map((g) => [g.stageKey, g.items.map((t) => t.id)])).toEqual([
      ['meeting', ['m1']],
      ['home', ['h1', 'h2']],
    ]);
  });
});
