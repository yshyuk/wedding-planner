// 견적 기록·지급과 예산 계산(설계서 §6.4, §13 예시 3). Node 가 직접 실행하므로 타입만 지우면 되는 문법만 쓴다.
// 예산 숫자는 저장하지 않는다. 기록에서 매번 계산한다.
import type { StageKey } from './stages.ts';
import type { UserId } from './types.ts';

export const QUOTE_STATUSES = ['planned', 'quoted', 'contracted', 'rejected'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const PAYMENT_KINDS = ['deposit', 'interim', 'balance', 'other'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

// 지급 일정 한 줄. 예정(plannedKrw·plannedDate)과 실제(paidKrw·paidDate)를 따로 둔다. 실제 지급액은 보낸 뒤에 채운다.
export type Payment = {
  id: string;
  quoteId: string;
  kind: PaymentKind;
  plannedKrw: number;
  plannedDate: string | null; // 'YYYY-MM-DD'
  paidKrw: number | null;
  paidDate: string | null; // 'YYYY-MM-DD'
};

// 한 업체의 상담·견적·계약 기록. totalKrw 는 업체가 부른 합계(사용자가 적는 값)이고 예산 계산에 쓰지 않는다.
export type Quote = {
  id: string;
  stageKey: StageKey;
  candidateId: string | null;
  vendorName: string;
  consultedAt: string | null; // 'YYYY-MM-DD'
  items: { label: string; amountKrw: number }[];
  totalKrw: number | null;
  liked: string;
  disliked: string;
  memo: string;
  status: QuoteStatus;
  contractDate: string | null; // 'YYYY-MM-DD'
  contractAmountKrw: number | null;
  payments: Payment[];
  updatedBy: UserId;
  updatedAt: number;
};

// 배분(allocated) / 계약 / 가용(배분 − 계약) / 지급 / 미지급(계약 − 지급). 배분이 없으면 가용도 null.
export type StageBudget = {
  allocatedKrw: number | null;
  contractedKrw: number;
  availableKrw: number | null;
  paidKrw: number;
  unpaidKrw: number;
  overpaidKrw: number;
  over: boolean;
};

function krw(value: number, what: string): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${what} must be a non-negative integer: ${value}`);
  return value;
}

// 계약 상태인 기록만 센다(계약 금액, 그 기록의 실제 지급액). 다른 상태의 기록에 적힌 지급은 계산에 넣지 않는다.
// 송금은 가용을 바꾸지 않고 미지급만 줄인다. 계약별 미지급과 초과 지급을 각각 합산한다.
export function stageBudget(
  allocatedKrw: number | null,
  quotes: Pick<Quote, 'status' | 'contractAmountKrw' | 'payments'>[],
): StageBudget {
  const allocated = allocatedKrw === null ? null : krw(allocatedKrw, 'allocatedKrw');
  let contractedKrw = 0;
  let paidKrw = 0;
  let unpaidKrw = 0;
  let overpaidKrw = 0;
  for (const q of quotes) {
    if (q.status !== 'contracted') continue;
    if (q.contractAmountKrw === null) throw new RangeError('contracted quote without contractAmountKrw');
    contractedKrw += krw(q.contractAmountKrw, 'contractAmountKrw');
    let paid = 0;
    for (const p of q.payments) if (p.paidKrw !== null) paid += krw(p.paidKrw, 'paidKrw');
    paidKrw += paid;
    unpaidKrw += Math.max(0, q.contractAmountKrw - paid);
    overpaidKrw += Math.max(0, paid - q.contractAmountKrw);
  }
  const availableKrw = allocated === null ? null : allocated - contractedKrw;
  return {
    allocatedKrw: allocated,
    contractedKrw,
    availableKrw,
    paidKrw,
    unpaidKrw,
    overpaidKrw,
    over: availableKrw !== null && availableKrw < 0,
  };
}

// 전체 합계. 계약·지급·미지급은 단계 합. 배분은 배분이 있는 단계만 더하고(모두 없으면 null),
// 가용은 배분 합계에서 모든 단계의 계약 금액을 뺀다.
// 한 단계라도 초과면 합계도 초과다.
export function totalBudget(rows: StageBudget[]): StageBudget {
  let allocatedKrw: number | null = null;
  let overpaidKrw = 0;
  let contractedKrw = 0;
  let paidKrw = 0;
  let unpaidKrw = 0;
  let anyOver = false;
  for (const r of rows) {
    contractedKrw += r.contractedKrw;
    paidKrw += r.paidKrw;
    unpaidKrw += r.unpaidKrw;
    overpaidKrw += r.overpaidKrw;
    anyOver ||= r.over;
    if (r.allocatedKrw !== null) {
      allocatedKrw = (allocatedKrw ?? 0) + r.allocatedKrw;
    }
  }
  const availableKrw = allocatedKrw === null ? null : allocatedKrw - contractedKrw;
  return {
    allocatedKrw,
    contractedKrw,
    availableKrw,
    paidKrw,
    unpaidKrw,
    overpaidKrw,
    over: anyOver || (availableKrw !== null && availableKrw < 0),
  };
}
