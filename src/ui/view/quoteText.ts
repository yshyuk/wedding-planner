// 견적 기록·예산 화면의 순수 함수들. 예산 숫자(배분·계약·가용·지급·미지급)는 API 가 계산한 값을 formatManwon 으로 쓰기만 한다.
// 화면이 직접 하는 계산은 견적 "항목 합계"(sumItems) 하나뿐이다.
import { formatManwon, MAX_KRW } from '../../shared/money.ts';
import type { PaymentKind, Quote, QuoteStatus, StageBudget } from '../../shared/budget.ts';
import { isValidDate } from '../../shared/time.ts';
import { afterChange } from './researchText';
import type { PaymentBody, QuoteBody } from './quoteTypes';

const MAN = 10_000;

export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  planned: '상담 예정',
  quoted: '견적 받음',
  contracted: '계약',
  rejected: '탈락',
};

export const PAYMENT_KIND_LABEL: Record<PaymentKind, string> = {
  deposit: '계약금',
  interim: '중도금',
  balance: '잔금',
  other: '기타',
};

// ── 금액 입력 ───────────────────────────────────────────────

// 만 원 단위 입력 → 원(정수). 비었으면 null, 숫자가 아니거나 음수면 NaN. 설정 화면의 전체 예산과 같은 규칙.
// 쉼표를 뺀 뒤 보통의 십진수(숫자, 소수 선택)만 받는다. '1e3'·'0x10'·부호·가운데 공백은 NaN.
export function parseManwon(manwon: string): number | null {
  const s = manwon.replaceAll(',', '').trim();
  if (s === '') return null;
  if (!/^[0-9]+(\.[0-9]+)?$/.test(s)) return NaN;
  return Math.round(Number(s) * MAN);
}

// 원 → 만 원 입력 글
export const manwonText = (krw: number | null) => (krw === null ? '' : String(krw / MAN));

// 서버가 받는 금액: 0 이상 MAX_KRW 이하의 정수(견적·지급·전체 예산·단계 배분 모두)
export const okKrw = (n: number | null): n is number => n !== null && Number.isSafeInteger(n) && n >= 0 && n <= MAX_KRW;

// ── 견적 합계 ───────────────────────────────────────────────

// 이름이 있고 금액이 0 이상의 정수인 줄만 더한다. 그런 줄이 없으면 null.
export function sumItems(items: readonly { label: string; amountKrw: number | null }[]): number | null {
  let sum: number | null = null;
  for (const it of items) {
    if (it.label.trim() === '' || it.amountKrw === null || !Number.isSafeInteger(it.amountKrw) || it.amountKrw < 0) continue;
    sum = (sum ?? 0) + it.amountKrw;
  }
  return sum;
}

// 카드에 보이는 합계: 업체가 말한 합계가 있으면 그것, 없으면 "항목 합계". 둘 다 있고 다르면 둘 다와 "항목 합계와 다름".
export function quoteTotalText(q: Pick<Quote, 'items' | 'totalKrw'>): { text: string; note: string | null } | null {
  const itemSum = sumItems(q.items);
  if (q.totalKrw === null) return itemSum === null ? null : { text: `항목 합계 ${formatManwon(itemSum)}`, note: null };
  const vendor = `견적 합계 ${formatManwon(q.totalKrw)}`;
  if (itemSum === null || itemSum === q.totalKrw) return { text: vendor, note: null };
  return { text: `${vendor} · 항목 합계 ${formatManwon(itemSum)}`, note: '항목 합계와 다름' };
}

// ── 예산 ────────────────────────────────────────────────────

export type BudgetCells = {
  allocated: string;
  contracted: string;
  available: string;
  paid: string;
  unpaid: string;
  over: boolean;
  overpaid: string | null;
  note: string | null;
};

// API 의 한 줄을 글로. 가용이 음수면 "초과 500만", 초과 지급은 별도 칸, 배분이 없으면 "—".
// 합계 줄은 가용이 남아도 초과한 단계가 있으면 over 가 참이다 → 따로 알린다.
export function budgetCells(r: StageBudget): BudgetCells {
  const negativeAvailable = r.availableKrw !== null && r.availableKrw < 0;
  return {
    allocated: r.allocatedKrw === null ? '—' : formatManwon(r.allocatedKrw),
    contracted: formatManwon(r.contractedKrw),
    available: r.availableKrw === null ? '—' : negativeAvailable ? `초과 ${formatManwon(-r.availableKrw!)}` : formatManwon(r.availableKrw),
    paid: formatManwon(r.paidKrw),
    unpaid: formatManwon(r.unpaidKrw),
    over: r.over,
    overpaid: r.overpaidKrw > 0 ? formatManwon(r.overpaidKrw) : null,
    note: r.over && !negativeAvailable ? '초과한 단계가 있습니다' : null,
  };
}

// API 가 준 두 숫자(전체 예산, 배분 합계)를 비교만 한다
export function allocationOverNote(totalBudgetKrw: number | null, allocatedSumKrw: number | null): string | null {
  return totalBudgetKrw !== null && allocatedSumKrw !== null && allocatedSumKrw > totalBudgetKrw ? '배분 합계가 전체 예산보다 많습니다' : null;
}

export function canFillByRatio(totalBudgetKrw: number | null, rows: readonly { allocatedKrw: number | null }[]): boolean {
  return totalBudgetKrw !== null && rows.some((r) => r.allocatedKrw === null);
}

// ── 후보와 기록 ─────────────────────────────────────────────

type Recency = Pick<Quote, 'id' | 'consultedAt' | 'updatedAt'>;

// 최근 기록 먼저: 상담일 최근(없으면 뒤), 고친 시각 최근, id(항상 같은 순서).
export function compareLatest(a: Recency, b: Recency): number {
  if (a.consultedAt !== b.consultedAt) {
    if (a.consultedAt === null) return 1;
    if (b.consultedAt === null) return -1;
    return a.consultedAt < b.consultedAt ? 1 : -1;
  }
  if (a.updatedAt !== b.updatedAt) return b.updatedAt - a.updatedAt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// 그 후보의 가장 최근 기록(확인 표시에 연결할 기본값). 없으면 null.
export function latestQuoteFor<Q extends Recency & Pick<Quote, 'candidateId'>>(quotes: readonly Q[], candidateId: string): Q | null {
  return quotes.filter((q) => q.candidateId === candidateId).sort(compareLatest)[0] ?? null;
}

// 확인 블록에서 실제로 연결할 상담 기록. 기록 목록이 낡았거나 아직 없으면 옛 목록을 쓰지 않고 null.
// 사용자가 고르기 전이면 지금 목록에서 그 후보의 가장 최근 기록(목록이 나중에 와도 그때 채워진다), 고른 뒤면 고른 것.
export function confirmQuoteId(
  d: { candidateId: string; quoteId: string | null; quoteChosen: boolean },
  quotes: readonly Quote[] | null,
  recordsStale: boolean,
): string | null {
  if (recordsStale || quotes === null) return null;
  if (d.quoteChosen) return d.quoteId;
  return latestQuoteFor(quotes, d.candidateId)?.id ?? null;
}

// "2026-12-20 · 견적 받음" / "날짜 없음 · 상담 예정"
export function linkTargetText(q: Pick<Quote, 'consultedAt' | 'status'>): string {
  return `${q.consultedAt ?? '날짜 없음'} · ${QUOTE_STATUS_LABEL[q.status]}`;
}

// "우리 기록 2 · 최근 계약 (2026-12-20)". 기록이 없으면 null.
export function candidateRecordSummary(quotes: readonly Quote[], candidateId: string): string | null {
  const count = quotes.filter((q) => q.candidateId === candidateId).length;
  const latest = latestQuoteFor(quotes, candidateId);
  if (!latest) return null;
  return `우리 기록 ${count} · 최근 ${QUOTE_STATUS_LABEL[latest.status]} (${latest.consultedAt ?? '날짜 없음'})`;
}

// ── 나란히 보기 ─────────────────────────────────────────────

export type CompareMatrix = {
  vendors: { id: string; name: string }[];
  rows: { label: string; cells: string[] }[];
  totals: string[];
};

// 업체를 열, 항목 이름(앞뒤 공백을 뺀 뒤 정확히 같은 것)을 행으로. 없는 칸은 "—". 같은 업체에 같은 이름이 둘이면 더하지 않고 " / " 로 잇는다.
export function compareMatrix(quotes: readonly Quote[]): CompareMatrix {
  const labels: string[] = [];
  for (const q of quotes) for (const it of q.items) if (!labels.includes(it.label.trim())) labels.push(it.label.trim());
  return {
    vendors: quotes.map((q) => ({ id: q.id, name: q.vendorName })),
    rows: labels.map((label) => ({
      label,
      cells: quotes.map((q) => {
        const amounts = q.items.filter((it) => it.label.trim() === label).map((it) => formatManwon(it.amountKrw));
        return amounts.length === 0 ? '—' : amounts.join(' / ');
      }),
    })),
    totals: quotes.map((q) => quoteTotalText(q)?.text ?? '—'),
  };
}

// ── 변경 뒤 상태 ────────────────────────────────────────────

// 확인 표시에 연결된 기록을 지우려 했을 때. 목록 위가 아니라 그 기록 카드에 보인다(QuoteList).
export const LINKED_REFUSAL = '확인 표시에 연결된 기록은 지울 수 없습니다';

export type QuoteOutcome = 'saved' | 'failed' | 'conflict' | 'not_found' | 'linked_to_confirmation';

export function quoteOutcomeOf(status: number | null, code: string | null): Exclude<QuoteOutcome, 'saved'> {
  if (status === 409 && code === 'linked_to_confirmation') return 'linked_to_confirmation';
  if (status === 409 && code === 'conflict') return 'conflict';
  if (status === 404) return 'not_found';
  return 'failed';
}

// 기록·지급·배분 변경 뒤 화면 상태. 저장됐는데(또는 그 사이 바뀌었는데) 다시 불러오지 못하면 stale:
// 그 숫자들을 지금 값처럼 보여 주지 않는다. 저장 자체가 거절·실패했으면 서버 값은 그대로이므로 숨기지 않는다.
export function afterQuoteChange(outcome: QuoteOutcome, reloaded: boolean): { notice: string | null; error: string | null; stale: boolean } {
  switch (outcome) {
    case 'saved':
    case 'failed':
      return afterChange(outcome, reloaded);
    case 'linked_to_confirmation':
      return { notice: null, error: LINKED_REFUSAL, stale: false };
    case 'conflict':
    case 'not_found': {
      const what = outcome === 'conflict' ? '그 사이 다른 곳에서 바뀌었습니다' : '그 사이 지워졌습니다';
      return { notice: `${what}. ${reloaded ? '새로 불러옵니다' : '새로 불러오지 못했습니다'}`, error: null, stale: !reloaded };
    }
  }
}

// ── 기록 입력 ───────────────────────────────────────────────

export type QuoteForm = {
  vendorName: string;
  consultedAt: string; // '' 또는 'YYYY-MM-DD'
  items: { label: string; manwon: string }[];
  totalManwon: string; // 업체가 말한 합계(선택)
  liked: string;
  disliked: string;
  memo: string;
  status: QuoteStatus;
  contractDate: string;
  contractManwon: string;
};

export type QuoteField = 'vendorName' | 'consultedAt' | 'items' | 'totalKrw' | 'liked' | 'disliked' | 'memo' | 'status' | 'contractDate' | 'contractAmountKrw';
export type FieldErrors = Partial<Record<QuoteField | 'form', string>>;

// 입력 칸을 고치면 그 칸의 오류를 지운다. 입력 칸 이름과 오류 이름이 다른 것(만 원 입력)은 맞춰 주고,
// 상태를 바꾸면 계약 칸의 오류도 지운다(계약이 아니면 그 칸이 사라지거나 다시 검사된다). 바뀐 것이 없으면 같은 객체.
const ERROR_KEYS: Record<keyof QuoteForm, QuoteField[]> = {
  vendorName: ['vendorName'],
  consultedAt: ['consultedAt'],
  items: ['items'],
  totalManwon: ['totalKrw'],
  liked: ['liked'],
  disliked: ['disliked'],
  memo: ['memo'],
  status: ['status', 'contractDate', 'contractAmountKrw'],
  contractDate: ['contractDate'],
  contractManwon: ['contractAmountKrw'],
};

export function clearFieldError(errors: FieldErrors, key: keyof QuoteForm): FieldErrors {
  const keys = ERROR_KEYS[key].filter((k) => errors[k] !== undefined);
  if (keys.length === 0) return errors;
  const next = { ...errors };
  for (const k of keys) delete next[k];
  return next;
}

export function emptyQuoteForm(): QuoteForm {
  return {
    vendorName: '',
    consultedAt: '',
    items: [{ label: '', manwon: '' }],
    totalManwon: '',
    liked: '',
    disliked: '',
    memo: '',
    status: 'planned',
    contractDate: '',
    contractManwon: '',
  };
}

export function quoteFormOf(q: Quote): QuoteForm {
  return {
    vendorName: q.vendorName,
    consultedAt: q.consultedAt ?? '',
    items: q.items.length > 0 ? q.items.map((it) => ({ label: it.label, manwon: manwonText(it.amountKrw) })) : [{ label: '', manwon: '' }],
    totalManwon: manwonText(q.totalKrw),
    liked: q.liked,
    disliked: q.disliked,
    memo: q.memo,
    status: q.status,
    contractDate: q.contractDate ?? '',
    contractManwon: manwonText(q.contractAmountKrw),
  };
}

// 입력 중 보여 줄 "항목 합계"용: 각 줄의 금액(못 읽으면 null)
export const formItems = (f: Pick<QuoteForm, 'items'>) => f.items.map((it) => ({ label: it.label, amountKrw: parseManwon(it.manwon) }));

const NUMBER_HINT = '0 이상의 숫자(만 원)로 넣어 주세요';

// 화면 값 → 보낼 본문. 맞지 않는 칸은 칸별 오류로. fixedVendor 면(후보에 붙은 기록) 업체 이름을 보내지 않는다.
// 계약이 아니면 계약 칸은 보내지 않는다(저장된 계약일·금액을 화면에 안 보이는 채로 지우지 않는다).
export function toQuoteBody(f: QuoteForm, opts: { fixedVendor: boolean }): { ok: true; body: QuoteBody } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const vendorName = f.vendorName.trim();
  if (!opts.fixedVendor && vendorName === '') errors.vendorName = '업체 이름을 넣어 주세요';
  if (f.consultedAt !== '' && !isValidDate(f.consultedAt)) errors.consultedAt = '날짜를 확인해 주세요';

  const items: QuoteBody['items'] = [];
  for (const line of f.items) {
    const label = line.label.trim();
    const amount = parseManwon(line.manwon);
    if (label === '' && amount === null) continue;
    if (label === '' || !okKrw(amount)) {
      errors.items = '항목마다 이름과 금액(만 원)을 함께 넣어 주세요';
      continue;
    }
    items.push({ label, amountKrw: amount });
  }

  const totalKrw = parseManwon(f.totalManwon);
  if (totalKrw !== null && !okKrw(totalKrw)) errors.totalKrw = NUMBER_HINT;

  let contract: Pick<QuoteBody, 'contractDate' | 'contractAmountKrw'> = {};
  if (f.status === 'contracted') {
    const amount = parseManwon(f.contractManwon);
    if (f.contractDate === '') errors.contractDate = '계약일을 넣어 주세요';
    else if (!isValidDate(f.contractDate)) errors.contractDate = '날짜를 확인해 주세요';
    if (amount === null) errors.contractAmountKrw = '계약 금액을 넣어 주세요';
    else if (!okKrw(amount)) errors.contractAmountKrw = NUMBER_HINT;
    contract = { contractDate: f.contractDate, contractAmountKrw: amount };
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    body: {
      ...(opts.fixedVendor ? {} : { vendorName }),
      consultedAt: f.consultedAt === '' ? null : f.consultedAt,
      items,
      totalKrw,
      liked: f.liked,
      disliked: f.disliked,
      memo: f.memo,
      status: f.status,
      ...contract,
    },
  };
}

const FIELD_ERROR: Record<QuoteField, string> = {
  vendorName: '업체 이름을 확인해 주세요',
  consultedAt: '상담일을 확인해 주세요',
  items: '견적 항목을 확인해 주세요',
  totalKrw: '업체가 말한 합계를 확인해 주세요',
  liked: '좋았던 점을 확인해 주세요',
  disliked: '아쉬웠던 점을 확인해 주세요',
  memo: '메모를 확인해 주세요',
  status: '상태를 확인해 주세요',
  contractDate: '계약일을 확인해 주세요',
  contractAmountKrw: '계약 금액을 확인해 주세요',
};
const FORM_ERROR = '입력한 값을 확인해 주세요';

// 서버의 400 { issues: [{ path, message }] } → 칸별 글. 모르는 칸이나 모양이면 폼 전체 오류.
export function fieldErrorsFrom(issues: unknown): FieldErrors {
  const out: FieldErrors = {};
  if (!Array.isArray(issues) || issues.length === 0) return { form: FORM_ERROR };
  for (const issue of issues) {
    const first = (issue as { path?: unknown })?.path;
    const key = Array.isArray(first) ? first[0] : undefined;
    if (typeof key === 'string' && key in FIELD_ERROR) out[key as QuoteField] = FIELD_ERROR[key as QuoteField];
    else out.form = FORM_ERROR;
  }
  return out;
}

// ── 지급 줄 ─────────────────────────────────────────────────

export function toPaymentBody(f: { kind: PaymentKind; plannedManwon: string; plannedDate: string }):
  | { ok: true; body: PaymentBody }
  | { ok: false; errors: Partial<Record<'plannedKrw' | 'plannedDate', string>> } {
  const errors: Partial<Record<'plannedKrw' | 'plannedDate', string>> = {};
  const planned = parseManwon(f.plannedManwon);
  if (planned === null) errors.plannedKrw = '예정 금액(만 원)을 넣어 주세요';
  else if (!okKrw(planned)) errors.plannedKrw = NUMBER_HINT;
  if (f.plannedDate !== '' && !isValidDate(f.plannedDate)) errors.plannedDate = '날짜를 확인해 주세요';
  if (Object.keys(errors).length > 0 || planned === null) return { ok: false, errors };
  return { ok: true, body: { kind: f.kind, plannedKrw: planned, plannedDate: f.plannedDate === '' ? null : f.plannedDate } };
}

export function toPaidBody(f: { manwon: string; date: string }):
  | { ok: true; body: { paidKrw: number; paidDate: string } }
  | { ok: false; errors: Partial<Record<'paidKrw' | 'paidDate', string>> } {
  const errors: Partial<Record<'paidKrw' | 'paidDate', string>> = {};
  const paid = parseManwon(f.manwon);
  if (paid === null) errors.paidKrw = '보낸 금액(만 원)을 넣어 주세요';
  else if (!okKrw(paid)) errors.paidKrw = NUMBER_HINT;
  if (f.date === '') errors.paidDate = '보낸 날을 넣어 주세요';
  else if (!isValidDate(f.date)) errors.paidDate = '날짜를 확인해 주세요';
  if (Object.keys(errors).length > 0 || paid === null) return { ok: false, errors };
  return { ok: true, body: { paidKrw: paid, paidDate: f.date } };
}
