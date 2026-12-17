import { describe, expect, it } from 'vitest';
import { BUDGET_SHARE, STAGES, suggestAllocation } from '../../shared/stages.ts';
import { GUIDES } from './guides';

describe('단계별 안내 초안', () => {
  it('모든 단계에 출처·작성일·할 일 3개 이상이 있고, 안내 단계에는 물어볼 것이 있다', () => {
    for (const s of STAGES) {
      const g = GUIDES[s.key];
      expect(g.sources.length).toBeGreaterThan(0);
      expect(g.sources.every((x) => /^https?:\/\//.test(x.url))).toBe(true);
      expect(g.writtenAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(g.todos.length).toBeGreaterThanOrEqual(3);
      if (!s.checklistOnly) expect(g.questions.length).toBeGreaterThan(0);
    }
  });

  it('예식장 안내에 가격 표시 의무, 참가격 통계의 범위, 성수기 차이, 상담 질문이 들어 있다', () => {
    const g = GUIDES.venue;
    const all = [...g.decide, ...g.lookInto, g.costRange, ...g.cautions].join('\n');
    expect(all).toContain('2025-11-12');
    expect(all).toContain('스드메');
    expect(all).toContain('성수기');
    const q = g.questions.join('\n');
    for (const word of ['보증 인원', '추가 요금', '위약금', '수용 인원']) expect(q).toContain(word);
  });

  it('할 일 시기는 0~36개월 전이거나 없음', () => {
    for (const s of STAGES) {
      for (const t of GUIDES[s.key].todos) {
        expect(t.text.trim().length).toBeGreaterThan(0);
        if (t.dueMonthsBefore !== null) {
          expect(Number.isInteger(t.dueMonthsBefore)).toBe(true);
          expect(t.dueMonthsBefore).toBeGreaterThanOrEqual(0);
          expect(t.dueMonthsBefore).toBeLessThanOrEqual(36);
        }
      }
    }
  });
});

describe('예산 나누기', () => {
  it('비율의 합은 1', () => {
    expect(Object.values(BUDGET_SHARE).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
  });

  it('만 원 단위로 내리고 남는 돈은 예식장에 더해 합이 전체 예산과 같다', () => {
    const alloc = suggestAllocation(50_000_000);
    expect(Object.values(alloc).reduce((a, b) => a + b, 0)).toBe(50_000_000);
    for (const s of STAGES) {
      if (s.key !== 'venue') expect(alloc[s.key] % 10_000).toBe(0);
    }

    const odd = suggestAllocation(33_333_333);
    expect(Object.values(odd).reduce((a, b) => a + b, 0)).toBe(33_333_333);
    expect(odd.venue).toBeGreaterThanOrEqual(Math.floor((33_333_333 * BUDGET_SHARE.venue) / 10_000) * 10_000);
  });
});
