import { describe, expect, it } from 'vitest';
import { addMonths, compareMonth, isValidDate, isValidMonth, kstDate, kstMonth } from './time.ts';

describe('한국 시간 날짜·월', () => {
  it('UTC 시각을 KST 날짜·월로 바꾼다', () => {
    expect(kstMonth(Date.UTC(2026, 11, 31, 15, 30))).toBe('2027-01'); // KST 2027-01-01 00:30
    expect(kstDate(Date.UTC(2026, 11, 31, 14, 59))).toBe('2026-12-31');
    expect(kstDate(Date.UTC(2026, 11, 31, 15, 0))).toBe('2027-01-01');
  });

  it('월을 더하고 빼며 해를 넘긴다', () => {
    expect(addMonths('2028-01', -12)).toBe('2027-01');
    expect(addMonths('2027-11', 3)).toBe('2028-02');
    expect(addMonths('2028-01', -1)).toBe('2027-12');
    expect(addMonths('2028-05', 0)).toBe('2028-05');
  });

  it('월을 비교한다', () => {
    expect(compareMonth('2027-12', '2028-01')).toBeLessThan(0);
    expect(compareMonth('2028-03', '2028-01')).toBeGreaterThan(0);
    expect(compareMonth('2028-01', '2028-01')).toBe(0);
  });

  it('월·날짜 형식을 검사한다', () => {
    expect(isValidMonth('2028-01')).toBe(true);
    expect(isValidMonth('2028-13')).toBe(false);
    expect(isValidMonth('2028-1')).toBe(false);
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2027-02-29')).toBe(false);
    expect(isValidDate('2028-02-19x')).toBe(false);
  });
});
