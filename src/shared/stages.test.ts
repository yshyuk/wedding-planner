import { describe, expect, it } from 'vitest';
import { recommendedWindow, STAGES } from './stages.ts';
import { isRegionCode, REGIONS, regionLabel } from './regions.ts';

describe('단계', () => {
  it('8단계가 정해진 순서와 값으로 있다', () => {
    expect(STAGES.map((s) => s.key)).toEqual([
      'meeting', 'venue', 'sdm', 'gifts', 'honeymoon', 'invitation', 'ceremony', 'home',
    ]);
    expect(STAGES.map((s) => [s.monthsBefore.from, s.monthsBefore.to])).toEqual([
      [12, 10], [12, 10], [9, 6], [5, 3], [8, 5], [3, 2], [2, 0], [6, 2],
    ]);
    expect(STAGES.filter((s) => s.research).map((s) => s.key)).toEqual(['venue']);
    expect(STAGES.filter((s) => s.checklistOnly).map((s) => s.key)).toEqual(['home']);
  });
});

describe('권장 시기', () => {
  it('날짜가 없으면 희망 시기 시작 월 기준, 대략', () => {
    expect(recommendedWindow('venue', { periodStart: '2028-01', confirmedDate: null }))
      .toEqual({ from: '2027-01', to: '2027-03', approximate: true });
  });

  it('날짜가 확정되면 그 달 기준', () => {
    expect(recommendedWindow('venue', { periodStart: '2028-01', confirmedDate: '2028-02-19' }))
      .toEqual({ from: '2027-02', to: '2027-04', approximate: false });
    expect(recommendedWindow('ceremony', { periodStart: null, confirmedDate: '2028-02-19' }))
      .toEqual({ from: '2027-12', to: '2028-02', approximate: false });
  });

  it('아무것도 없으면 null', () => {
    expect(recommendedWindow('venue', { periodStart: null, confirmedDate: null })).toBeNull();
  });
});

describe('지역', () => {
  it('17개 시·도와 서울 25개 구', () => {
    expect(REGIONS.filter((r) => r.parent === null)).toHaveLength(17);
    expect(REGIONS.filter((r) => r.parent === 'seoul')).toHaveLength(25);
    expect(new Set(REGIONS.map((r) => r.code)).size).toBe(REGIONS.length);
  });

  it('코드를 검사하고 라벨을 준다', () => {
    expect(isRegionCode('seoul/mapo')).toBe(true);
    expect(isRegionCode('busan')).toBe(true);
    expect(isRegionCode('서울 어딘가')).toBe(false);
    expect(regionLabel('seoul/mapo')).toBe('서울특별시 마포구');
    expect(regionLabel('seoul')).toBe('서울특별시');
  });
});
