// 예식장 조사 화면에 보이는 글을 만드는 순수 함수들. 금액은 formatManwon 으로 쓰기만 하고 더하거나 빼지 않는다.
// 총액은 API 응답의 pricing(priceCandidate 의 계산)만 보여 준다.
import { formatManwon } from '../../shared/money.ts';
import { regionLabel } from '../../shared/regions.ts';
import type { EffectiveItem, PriceMark } from '../../shared/research/marks.ts';
import type { CandidatePricing, RequiredExtra } from '../../shared/research/pricing.ts';
import type { FailReason, Grade, Hall, ItemKind, PriceItem, Season, Stat } from '../../shared/research/schema.ts';
import type { WeddingInfo } from '../../shared/stages.ts';
import { kstDate } from '../../shared/time.ts';
import type { MissingCondition, ViewStatus } from './researchTypes';

const KST_OFFSET_MS = 9 * 60 * 60_000;

const GRADE_LABEL: Record<Grade, string> = { original: '원문 확인', republished: '전재 인용', estimated: '추정' };

export function gradeLabel(g: Grade): string {
  return GRADE_LABEL[g];
}

// 계산된 줄이 하나면 "금액(줄 이름)", 둘 이상이면 "최저 ~ 최고"(같으면 금액 하나). 보류된 줄이 있으면 " · <이름들> 계산 보류".
// 하객 수를 모르면 금액을 쓰지 않고 "하객 수를 넣으면 계산됩니다"(확인할 값이 있는 보류처럼 보이지 않게).
export function headlineText(p: CandidatePricing, guestCount: number | null): string {
  if (guestCount === null) return '하객 수를 넣으면 계산됩니다';
  const h = p.headline;
  if (h.status === 'held') return '총액 계산 보류';
  const computed = p.lines.filter((l) => l.status === 'computed');
  const amount =
    computed.length === 1
      ? `${formatManwon(h.minKrw)}(${computed[0].label})`
      : h.minKrw === h.maxKrw
        ? formatManwon(h.minKrw)
        : `${formatManwon(h.minKrw)} ~ ${formatManwon(h.maxKrw)}`;
  return h.heldLabels.length > 0 ? `${amount} · ${h.heldLabels.join(', ')} 계산 보류` : amount;
}

const statText = (s: Stat) => `${s.region} ${formatManwon(s.amountKrw)} (${s.asOf})`;

// 대표 금액 옆: 어느 총액 줄에도 들지 않은 필수 비용이 있으면 "필수 비용 N건 별도"(더하지 않는다)
export function requiredExtraNote(p: Pick<CandidatePricing, 'requiredNotInTotal'>): string | null {
  const n = p.requiredNotInTotal.length;
  return n === 0 ? null : `필수 비용 ${n}건 별도`;
}

// "총액에 들지 않은 필수 비용" 목록 한 줄: "꽃장식 5만 (개당) · 추정 · 확인 필요"
export function requiredExtraLine(r: RequiredExtra): string {
  const parts = [`${r.label} ${amountText(r)} (${UNIT_LABEL[r.unit]})`, GRADE_LABEL[r.grade]];
  if (r.needsCheck) parts.push('확인 필요');
  return parts.join(' · ');
}

// 후보 카드의 조사 일시. 최근 결과(latestResultId)에 없던 후보면 덧붙인다(목록 머리의 시각이 그 후보의 시각이 아니므로).
export function candidateResearchedText(c: { lastResearchedAt: number; lastResultId: string }, latestResultId: string | null): string {
  const date = `조사 ${shortDate(c.lastResearchedAt)}`;
  return latestResultId !== null && c.lastResultId !== latestResultId ? `${date} · 이번 조사에 없던 곳` : date;
}

// 홀 수용 인원이 하객 수보다 적으면 "착석 200석 — 하객 300명보다 적음". 비교만 하고 계산은 하지 않는다.
export function capacityNote(h: Pick<Hall, 'capacity'>, guestCount: number | null): string | null {
  if (h.capacity === null || guestCount === null || h.capacity >= guestCount) return null;
  return `착석 ${h.capacity.toLocaleString('en-US')}석 — 하객 ${guestCount.toLocaleString('en-US')}명보다 적음`;
}

// 예식장 단독 통계, 스드메 등이 함께 든 통계(wedding_total), 그 밖의 통계(other)를 따로. 뒤의 둘은 후보와 바로 비교할 수 없다.
// 높다·낮다는 판단은 하지 않는다.
export function statsText(stats: Stat[]): { venueOnly: string; reference: string[]; other: string[] } {
  if (stats.length === 0) return { venueOnly: '가져오지 못함', reference: [], other: [] };

  const venue = stats.filter((s) => s.kind === 'venue_only');
  const inRegion = venue.filter((s) => s.inRequestedRegion);
  const venueOnly =
    venue.length === 0
      ? '예식장 단독 평균 미확인'
      : inRegion.length > 0
        ? inRegion.map(statText).join(' · ')
        : ['요청 지역: 미확인', ...venue.map(statText)].join(' · ');

  const line = (s: Stat) => `${s.region} ${formatManwon(s.amountKrw)} (${s.asOf}, ${s.includes}) · 후보 금액과 바로 비교할 수 없음`;
  const reference = stats.filter((s) => s.kind === 'wedding_total').map(line);
  const other = stats.filter((s) => s.kind === 'other').map(line);
  return { venueOnly, reference, other };
}

const FAIL_TEXT: Record<FailReason, string> = {
  timeout: '정해진 시간 안에 끝나지 않았습니다',
  invalid_format: '결과 형식이 맞지 않았습니다',
  no_candidates: '후보를 찾지 못했습니다',
  login_expired: '조사 담당 컴퓨터의 Claude 로그인이 만료됐습니다',
  rate_limited: 'Claude 사용 한도에 걸렸습니다. 잠시 뒤 다시 요청해 주세요',
  cli_missing: '조사 담당 컴퓨터에서 Claude 를 찾지 못했습니다',
  cli_error: '조사 프로그램에서 오류가 났습니다',
};

export function requestStatusText(r: { status: ViewStatus; failReason: FailReason | null; researcherStale: boolean }): {
  text: string;
  canRetry: boolean;
} {
  switch (r.status) {
    case 'queued':
      return { text: r.researcherStale ? '조사 담당 컴퓨터가 응답하지 않습니다' : '조사 대기 중', canRetry: false };
    case 'running':
      return { text: '조사 중', canRetry: false };
    case 'done':
      return { text: '조사 완료', canRetry: false };
    case 'failed':
      return { text: r.failReason ? `실패: ${FAIL_TEXT[r.failReason]}` : '실패', canRetry: true };
    case 'interrupted':
      return { text: '조사가 중간에 끊겼습니다', canRetry: true };
  }
}

// 상태가 바뀔 수 있는 동안만 다시 불러온다
export function shouldPoll(status: ViewStatus): boolean {
  return status === 'queued' || status === 'running';
}

// 끝나지 않은 요청(끊긴 것 포함)이 있으면 새 요청을 받지 않는다(서버도 409). 끊긴 것은 [다시 요청]으로.
export function blocksNewRequest(status: ViewStatus): boolean {
  return status === 'queued' || status === 'running' || status === 'interrupted';
}

// ── 가격 항목 ────────────────────────────────────────────────

const KIND_LABEL: Record<ItemKind, string> = { rental: '대관료', meal: '식대', decoration: '장식비', other: '기타' };
const SEASON_LABEL: Record<Season, string> = { peak: '성수기', offpeak: '비수기', any: '' };
const UNIT_LABEL: Record<PriceItem['unit'], string> = { per_person: '1인당', per_event: '1회', per_item: '개당' };

export const kindLabel = (k: ItemKind) => KIND_LABEL[k];
export const seasonLabel = (s: Season) => SEASON_LABEL[s];
export const unitLabel = (u: PriceItem['unit']) => UNIT_LABEL[u];
export const missingKindLabel = (k: 'rental' | 'meal') => `${KIND_LABEL[k]} 미확인`;

// 상한이 하한과 다를 때만 범위로
export function amountText(a: { amountKrw: number | null; amountMaxKrw: number | null }): string {
  const { amountKrw: lo, amountMaxKrw: hi } = a;
  if (lo === null && hi === null) return '금액 미확인';
  if (lo === null) return `~ ${formatManwon(hi!)}`;
  if (hi === null || hi === lo) return formatManwon(lo);
  return `${formatManwon(lo)} ~ ${formatManwon(hi)}`;
}

// 'MM/DD' (KST)
export function shortDate(ms: number): string {
  return kstDate(ms).slice(5).replace('-', '/');
}

// 'MM/DD HH:mm' (KST)
export function shortDateTime(ms: number): string {
  return `${shortDate(ms)} ${new Date(ms + KST_OFFSET_MS).toISOString().slice(11, 16)}`;
}

// "이전 확인: 꽃장식 · 토요일 저녁 850만 원 (12/20)". 항목 이름은 '#<key>' 로 저장한 것(같은 이름이 둘)과 빈 것은 뺀다.
export function previousConfirmationText(m: PriceMark): string {
  const label = m.label.trim() && !m.label.startsWith('#') ? `${m.label.trim()} · ` : '';
  const condition = m.condition.trim() ? `${m.condition.trim()} ` : '';
  return `이전 확인: ${label}${condition}${amountText(m)} 원 (${shortDate(m.createdAt)})`;
}

// 항목 옆 버튼: 보류된 항목은 [상담에서 확인함], 보류되지 않은 항목은 [확인 필요로 표시].
// 금액이 하나도 없는 항목에는 표시할 금액이 없어 버튼을 두지 않는다(상한만 있어도 둔다). 이유 글이 아니라 held 로만 판단한다.
export function markActionFor(it: EffectiveItem): 'confirm' | 'flag' | null {
  if (it.amountKrw === null && it.amountMaxKrw === null) return null;
  return it.held ? 'confirm' : 'flag';
}

// [상담에서 확인함] 확인 블록에 보이는 "무엇을": 홀(없으면 업체 공통) · 종류 · 항목 이름 · 시기 · 조건 글 · 금액
export function confirmTargetText(halls: readonly Hall[], it: PriceItem): string {
  const hall = it.hallKey === null ? '업체 공통' : (halls.find((h) => h.key === it.hallKey)?.name ?? it.hallKey);
  return [hall, kindLabel(it.kind), it.label.trim(), seasonLabel(it.season), it.condition.trim(), amountText(it)].filter((x) => x !== '').join(' · ');
}

// 확인 블록을 열 때 붙잡아 둔 항목. 요청은 이 값으로만 만든다.
// quoteId·quoteChosen: 사용자가 블록에서 고른 상담 기록(quoteChosen 이 false 면 아직 고르지 않음).
// 실제로 보낼 기록은 quoteText 의 confirmQuoteId 가 지금 기록 목록으로 정한다(목록이 낡았으면 null).
export type ConfirmDraft = {
  candidateId: string;
  itemKey: string;
  amountKrw: number | null;
  amountMaxKrw: number | null;
  resultId: string;
  quoteId: string | null;
  quoteChosen: boolean;
};

// 새로 불러온 목록에서도 블록이 그대로 그려질 수 있는지: 후보가 남아 있고 제외되지 않았으며(제외한 후보는 항목을 그리지 않는다),
// 같은 결과·같은 항목·같은 금액이어야 한다.
export function draftStillValid(
  d: ConfirmDraft,
  candidates: readonly {
    id: string;
    lastResultId: string;
    interest: 'none' | 'liked' | 'excluded';
    items: readonly Pick<PriceItem, 'key' | 'amountKrw' | 'amountMaxKrw'>[];
  }[],
): boolean {
  const c = candidates.find((x) => x.id === d.candidateId);
  if (!c || c.interest === 'excluded' || c.lastResultId !== d.resultId) return false;
  const it = c.items.find((x) => x.key === d.itemKey);
  return !!it && it.amountKrw === d.amountKrw && it.amountMaxKrw === d.amountMaxKrw;
}

// 표시·관심 변경 뒤 화면 상태. 바뀐 뒤 다시 불러오지 못하면(stale) 예전 총액을 지금 값처럼 보여 주지 않는다.
// 저장 자체가 실패했으면 서버 값은 그대로이므로 숨기지 않는다.
export type ChangeOutcome = 'saved' | 'amount_changed' | 'unknown_quote' | 'failed';

export function afterChange(outcome: ChangeOutcome, reloaded: boolean): { notice: string | null; error: string | null; stale: boolean } {
  switch (outcome) {
    case 'failed':
      return { notice: null, error: '저장하지 못했습니다. 다시 시도해 주세요', stale: false };
    case 'saved':
      return reloaded
        ? { notice: null, error: null, stale: false }
        : { notice: '저장은 됐지만 새로 불러오지 못했습니다', error: null, stale: true };
    case 'amount_changed':
      return {
        notice: reloaded ? '그 사이 금액이 바뀌었습니다. 새로 불러옵니다' : '그 사이 금액이 바뀌었습니다. 새로 불러오지 못했습니다',
        error: null,
        stale: !reloaded,
      };
    case 'unknown_quote':
      return {
        notice: reloaded ? '그 기록을 찾을 수 없습니다' : '그 기록을 찾을 수 없습니다. 새로 불러오지 못했습니다',
        error: null,
        stale: !reloaded,
      };
  }
}

// ── 요청 ─────────────────────────────────────────────────────

type Conditions = Pick<WeddingInfo, 'regions' | 'guestCount' | 'periodStart' | 'periodEnd' | 'confirmedDate'>;

function monthText(month: string, withYear: boolean): string {
  const [y, m] = month.split('-').map(Number);
  return withYear ? `${y}년 ${m}월` : `${m}월`;
}

function periodText(w: Conditions): string {
  if (w.periodStart) {
    const end = w.periodEnd ?? w.periodStart;
    if (end === w.periodStart) return monthText(w.periodStart, true);
    if (end.slice(0, 4) === w.periodStart.slice(0, 4)) return `${w.periodStart.slice(0, 4)}년 ${Number(w.periodStart.slice(5))}~${monthText(end, false)}`;
    return `${monthText(w.periodStart, true)} ~ ${monthText(end, true)}`;
  }
  if (w.confirmedDate) {
    const [y, m, d] = w.confirmedDate.split('-').map(Number);
    return `${y}년 ${m}월 ${d}일`;
  }
  return '시기 미정';
}

// "서울특별시 · 하객 300명 · 2028년 1~3월 · 예산 미정"
export function conditionsText(w: Conditions, budgetKrw: number | null): string {
  return [
    w.regions.length > 0 ? w.regions.map(regionLabel).join(', ') : '지역 미정',
    w.guestCount !== null ? `하객 ${w.guestCount.toLocaleString('en-US')}명` : '하객 수 미정',
    periodText(w),
    budgetKrw !== null ? `예산 ${formatManwon(budgetKrw)}` : '예산 미정',
  ].join(' · ');
}

// 서버(routes/research.ts buildVenueInput)와 같은 규칙. 희망 기간이 없어도 확정 날짜가 있으면 시기는 있다.
export function missingConditions(w: Conditions): MissingCondition[] {
  const missing: MissingCondition[] = [];
  if (w.regions.length === 0) missing.push('regions');
  if (w.guestCount === null) missing.push('guestCount');
  if (w.periodStart === null && w.confirmedDate === null) missing.push('period');
  return missing;
}

const MISSING_LABEL: Record<MissingCondition, string> = { regions: '지역', guestCount: '하객 수', period: '희망 시기' };

export function missingText(missing: MissingCondition[]): string {
  return missing.map((m) => MISSING_LABEL[m]).join(', ');
}

// ── 목록 머리 ────────────────────────────────────────────────

// "후보 8곳 · 조사 12/11 11:51 · 원문 확인 0 / 전재 인용 8 / 추정 0". 최근 결과를 읽지 못했으면 후보 수만.
export function listHeaderText(count: number, researchedAt: number | null, gradeCounts: Record<Grade, number> | null): string {
  const parts = [`후보 ${count}곳`];
  if (researchedAt !== null) parts.push(`조사 ${shortDateTime(researchedAt)}`);
  if (gradeCounts) {
    parts.push(`${GRADE_LABEL.original} ${gradeCounts.original} / ${GRADE_LABEL.republished} ${gradeCounts.republished} / ${GRADE_LABEL.estimated} ${gradeCounts.estimated}`);
  }
  return parts.join(' · ');
}
