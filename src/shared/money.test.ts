import { describe, expect, it } from 'vitest';
import { formatManwon } from './money.ts';

describe('formatManwon', () => {
  it('만 원 단위로 줄여 쓴다', () => {
    expect(formatManwon(20_100_000)).toBe('2,010만');
    expect(formatManwon(30_440_000)).toBe('3,044만');
    expect(formatManwon(78_000)).toBe('7.8만');
  });

  it('만 원보다 작으면 원으로 쓴다', () => {
    expect(formatManwon(7_700)).toBe('7,700원');
    expect(formatManwon(0)).toBe('0원');
  });

  it('억이 넘으면 억과 만을 나눠 쓴다', () => {
    expect(formatManwon(120_000_000)).toBe('1억 2,000만');
    expect(formatManwon(100_000_000)).toBe('1억');
    expect(formatManwon(1_234_560_000)).toBe('12억 3,456만');
  });

  it('만 원 아래 자리는 소수 한 자리까지만 남긴다', () => {
    expect(formatManwon(12_345_678)).toBe('1,234.6만');
    expect(formatManwon(10_000)).toBe('1만');
  });

  it('억 단위에서는 만 원 아래를 반올림한다', () => {
    expect(formatManwon(100_004_000)).toBe('1억');
    expect(formatManwon(199_999_999)).toBe('2억');
  });

  it('음수는 앞에 - 를 붙인다', () => {
    expect(formatManwon(-3_000_000)).toBe('-300만');
  });
});
