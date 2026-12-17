import { describe, expect, it } from 'vitest';
import { stageBudget, totalBudget, type Payment, type StageBudget } from './budget.ts';

describe('stageBudget — 예시 3', () => {
  const contracted = (payments: { paidKrw: number | null }[]) => [{ status: 'contracted' as const, contractAmountKrw: 15_000_000, payments: payments as Payment[] }];
  it('계약 전', () => expect(stageBudget(20_000_000, []))
    .toEqual({ allocatedKrw: 20_000_000, contractedKrw: 0, availableKrw: 20_000_000, paidKrw: 0, overpaidKrw: 0, unpaidKrw: 0, over: false }));
  it('계약 직후(송금 전): 가용 500만, 미지급 1,500만', () => expect(stageBudget(20_000_000, contracted([{ paidKrw: null }])))
    .toEqual({ allocatedKrw: 20_000_000, contractedKrw: 15_000_000, availableKrw: 5_000_000, paidKrw: 0, overpaidKrw: 0, unpaidKrw: 15_000_000, over: false }));
  it('계약금 300만 송금 후: 가용은 그대로 500만, 미지급 1,200만', () => expect(stageBudget(20_000_000, contracted([{ paidKrw: 3_000_000 }, { paidKrw: null }])))
    .toEqual({ allocatedKrw: 20_000_000, contractedKrw: 15_000_000, availableKrw: 5_000_000, paidKrw: 3_000_000, overpaidKrw: 0, unpaidKrw: 12_000_000, over: false }));
  it('견적만 받은 기록과 탈락한 기록은 계약에 들지 않는다', () => expect(stageBudget(20_000_000, [
    { status: 'quoted', contractAmountKrw: null, payments: [] }, { status: 'rejected', contractAmountKrw: 9_000_000, payments: [] },
  ]).contractedKrw).toBe(0));
  it('배분보다 많이 계약하면 초과다', () => expect(stageBudget(10_000_000, contracted([]))).toMatchObject({ availableKrw: -5_000_000, over: true }));
  it('배분이 없으면 가용은 비운다', () => expect(stageBudget(null, contracted([]))).toMatchObject({ availableKrw: null, over: false, overpaidKrw: 0, unpaidKrw: 15_000_000 }));
  it('계약 없이 바로 낸 돈은 계약과 지급이 같다', () => expect(stageBudget(1_000_000, [{ status: 'contracted', contractAmountKrw: 300_000, payments: [{ paidKrw: 300_000 }] as Payment[] }]))
    .toMatchObject({ contractedKrw: 300_000, paidKrw: 300_000, overpaidKrw: 0, unpaidKrw: 0, availableKrw: 700_000 }));
});

describe('stageBudget — 그 밖의 규칙', () => {
  const pay = (paidKrw: number | null) => ({ paidKrw }) as Payment;

  it('계약이 아닌 기록의 지급은 계산에 넣지 않는다', () =>
    expect(stageBudget(5_000_000, [{ status: 'quoted', contractAmountKrw: 2_000_000, payments: [pay(1_000_000)] }]))
      .toEqual({ allocatedKrw: 5_000_000, contractedKrw: 0, availableKrw: 5_000_000, paidKrw: 0, overpaidKrw: 0, unpaidKrw: 0, over: false }));

  it('계약 기록이 둘이면 둘 다 더한다', () =>
    expect(stageBudget(10_000_000, [
      { status: 'contracted', contractAmountKrw: 4_000_000, payments: [pay(1_000_000)] },
      { status: 'contracted', contractAmountKrw: 3_000_000, payments: [pay(500_000), pay(null)] },
    ])).toEqual({ allocatedKrw: 10_000_000, contractedKrw: 7_000_000, availableKrw: 3_000_000, paidKrw: 1_500_000, overpaidKrw: 0, unpaidKrw: 5_500_000, over: false }));

  it('초과 지급과 다른 계약의 미지급을 각각 집계한다', () =>
    expect(stageBudget(null, [{ status: 'contracted', contractAmountKrw: 1_000_000, payments: [pay(1_200_000)] }, { status: 'contracted', contractAmountKrw: 200_000, payments: [] }])).toMatchObject({ unpaidKrw: 200_000, overpaidKrw: 200_000 }));

  it('배분과 계약이 같으면 초과가 아니다', () =>
    expect(stageBudget(1_000_000, [{ status: 'contracted', contractAmountKrw: 1_000_000, payments: [] }])).toMatchObject({ availableKrw: 0, over: false }));

  it('정수가 아니거나 음수인 금액은 계산하지 않는다', () => {
    expect(() => stageBudget(1.5, [])).toThrow(RangeError);
    expect(() => stageBudget(-1, [])).toThrow(RangeError);
    expect(() => stageBudget(0, [{ status: 'contracted', contractAmountKrw: -1, payments: [] }])).toThrow(RangeError);
    expect(() => stageBudget(0, [{ status: 'contracted', contractAmountKrw: 1, payments: [pay(0.5)] }])).toThrow(RangeError);
    expect(() => stageBudget(0, [{ status: 'contracted', contractAmountKrw: null, payments: [] }])).toThrow(RangeError);
  });
});

describe('totalBudget', () => {
  const row = (allocatedKrw: number | null, contractedKrw: number, paidKrw: number): StageBudget =>
    stageBudget(allocatedKrw, contractedKrw === 0 ? [] : [{ status: 'contracted', contractAmountKrw: contractedKrw, payments: [{ paidKrw } as Payment] }]);

  it('total은 단계 합이다', () =>
    expect(totalBudget([row(20_000_000, 15_000_000, 3_000_000), row(5_000_000, 0, 0), row(1_000_000, 1_500_000, 0)]))
      .toEqual({ allocatedKrw: 26_000_000, contractedKrw: 16_500_000, availableKrw: 9_500_000, paidKrw: 3_000_000, overpaidKrw: 0, unpaidKrw: 13_500_000, over: true }));

  it('배분 없는 단계의 계약은 가용·계약·미지급에 모두 반영한다', () =>
    expect(totalBudget([row(20_000_000, 15_000_000, 3_000_000), row(null, 2_000_000, 500_000)]))
      .toEqual({ allocatedKrw: 20_000_000, contractedKrw: 17_000_000, availableKrw: 3_000_000, paidKrw: 3_500_000, overpaidKrw: 0, unpaidKrw: 13_500_000, over: false }));

  it('모든 단계에 배분이 없으면 배분과 가용은 비운다', () =>
    expect(totalBudget([row(null, 2_000_000, 0), row(null, 0, 0)]))
      .toEqual({ allocatedKrw: null, contractedKrw: 2_000_000, availableKrw: null, paidKrw: 0, overpaidKrw: 0, unpaidKrw: 2_000_000, over: false }));

  it('한 단계라도 초과면 합계 가용이 남아도 초과다', () =>
    expect(totalBudget([row(20_000_000, 0, 0), row(1_000_000, 1_500_000, 0)])).toMatchObject({ availableKrw: 19_500_000, over: true }));

  it('단계가 없으면 0과 비움', () =>
    expect(totalBudget([])).toEqual({ allocatedKrw: null, contractedKrw: 0, availableKrw: null, paidKrw: 0, overpaidKrw: 0, unpaidKrw: 0, over: false }));
});
