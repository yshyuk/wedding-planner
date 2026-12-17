// 준비 단계와 권장 시기. Node 가 직접 실행하므로 타입만 지우면 되는 문법만 쓴다.
import { addMonths } from './time.ts';
import type { UserId } from './types.ts';

export type StageKey = 'meeting' | 'venue' | 'sdm' | 'gifts' | 'honeymoon' | 'invitation' | 'ceremony' | 'home';

export const STAGE_STATUSES = ['not_started', 'in_progress', 'done'] as const;
export type StageStatus = (typeof STAGE_STATUSES)[number];

export type StageDef = {
  key: StageKey;
  label: string;
  // 예식일이 속한 달 기준 몇 개월 전부터(from) 몇 개월 전까지(to)
  monthsBefore: { from: number; to: number };
  research: boolean; // 조사 요청을 받는 단계
  checklistOnly: boolean; // 안내 없이 체크리스트·예산만 가진 단계
};

export const STAGES: readonly StageDef[] = [
  { key: 'meeting', label: '상견례', monthsBefore: { from: 12, to: 10 }, research: false, checklistOnly: false },
  { key: 'venue', label: '예식장', monthsBefore: { from: 12, to: 10 }, research: true, checklistOnly: false },
  { key: 'sdm', label: '스드메', monthsBefore: { from: 9, to: 6 }, research: false, checklistOnly: false },
  { key: 'gifts', label: '예물·예복', monthsBefore: { from: 5, to: 3 }, research: false, checklistOnly: false },
  { key: 'honeymoon', label: '신혼여행', monthsBefore: { from: 8, to: 5 }, research: false, checklistOnly: false },
  { key: 'invitation', label: '청첩장', monthsBefore: { from: 3, to: 2 }, research: false, checklistOnly: false },
  { key: 'ceremony', label: '본식 준비', monthsBefore: { from: 2, to: 0 }, research: false, checklistOnly: false },
  { key: 'home', label: '신혼집·혼수', monthsBefore: { from: 6, to: 2 }, research: false, checklistOnly: true },
];

// 단계 안내. 화면에서는 React 텍스트로만 그린다(HTML·마크다운 없음). 링크는 http/https 만.
export type Guide = {
  decide: string[]; // 이 단계에서 정할 것
  lookInto: string[]; // 알아볼 것
  costRange: string; // 보통 드는 비용 범위(기준 시점과 함께). 근거가 없으면 그렇다고 적는다
  cautions: string[]; // 계약할 때 주의할 점
  questions: string[]; // 상담 때 물어볼 것
  sources: { title: string; url: string }[];
  writtenAt: string; // 'YYYY-MM-DD'
};

// 전체 예산을 단계별로 나누는 제안 비율(합 1).
// 근거 없음 — 임시 비율. 단계별 예산 비중을 한꺼번에 보여 주는 공개 통계를 찾지 못했다(2026-12-11 조사).
// 참고한 것은 예식장:스드메 비율 하나뿐이다: 참가격 2026-10 평균 계약금액 예식장 1,788만 원, 스드메 324만 원
// (뉴스1 보도, src/worker/content/guides.ts 의 venue·sdm sources). 나머지 단계 값은 두 사람이 고쳐 쓰라고 둔 자리 값이다.
export const BUDGET_SHARE: Record<StageKey, number> = {
  meeting: 0.01,
  venue: 0.4,
  sdm: 0.08,
  gifts: 0.12,
  honeymoon: 0.15,
  invitation: 0.01,
  ceremony: 0.03,
  home: 0.2,
};

const ALLOCATION_UNIT_KRW = 10_000;

// 비율대로 나눠 단계마다 만 원 단위로 내리고, 남는 돈(만 원 미만 포함)은 예식장(venue)에 더한다. 합은 전체 예산과 같다.
export function suggestAllocation(totalBudgetKrw: number): Record<StageKey, number> {
  const alloc = {} as Record<StageKey, number>;
  let assigned = 0;
  for (const s of STAGES) {
    // 원 단위로 먼저 반올림해 0.15 × 금액 같은 부동소수 오차로 만 원이 덜 잡히지 않게 한다
    const amount = Math.floor(Math.round(totalBudgetKrw * BUDGET_SHARE[s.key]) / ALLOCATION_UNIT_KRW) * ALLOCATION_UNIT_KRW;
    alloc[s.key] = amount;
    assigned += amount;
  }
  alloc.venue += totalBudgetKrw - assigned;
  return alloc;
}

export function isStageKey(key: string): key is StageKey {
  return STAGES.some((s) => s.key === key);
}

// 두 사람이 정한 결혼 조건. tasteMemo 는 두 사람의 기록용 자유 글이라 조사 프로그램에 넘기는 값에 절대 넣지 않는다.
export type WeddingInfo = {
  periodStart: string | null; // 'YYYY-MM'
  periodEnd: string | null; // 'YYYY-MM'
  confirmedDate: string | null; // 'YYYY-MM-DD'
  regions: string[]; // regions.ts 의 코드
  guestCount: number | null;
  totalBudgetKrw: number | null;
  tasteMemo: string;
};

// GET /api/wedding 응답. updatedBy 는 아직 아무도 고치지 않았으면 null.
export type WeddingView = WeddingInfo & { updatedBy: UserId | null; updatedAt: number };

export type RecommendedWindow = { from: string; to: string; approximate: boolean };

// 날짜가 확정되면 그 달, 아니면 희망 시기의 시작 월을 기준으로 계산하고 "대략"으로 표시한다.
export function recommendedWindow(
  stage: StageKey,
  w: Pick<WeddingInfo, 'periodStart' | 'confirmedDate'>,
): RecommendedWindow | null {
  const def = STAGES.find((s) => s.key === stage);
  if (!def) return null;
  const base = w.confirmedDate ? w.confirmedDate.slice(0, 7) : w.periodStart;
  if (!base) return null;
  return {
    from: addMonths(base, -def.monthsBefore.from),
    to: addMonths(base, -def.monthsBefore.to),
    approximate: !w.confirmedDate,
  };
}

// GET /api/stages 의 한 항목
export type StageView = {
  key: StageKey;
  label: string;
  status: StageStatus;
  budgetKrw: number | null;
  window: RecommendedWindow | null;
  research: boolean;
  checklistOnly: boolean;
  guide: Guide;
  updatedBy: UserId | null;
  updatedAt: number;
};
