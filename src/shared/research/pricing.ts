// 예식장 후보의 총액 계산. 더하는 일은 이 함수만 한다(조사 모델이 적은 합계는 받지 않는다).
// 확인 필요(held)이거나 금액이 없는 항목, 빠진 필수 항목이 있는 줄은 합계를 내지 않고 "계산 보류"로 둔다.
// 보류된 줄에는 확인된 부분의 합과 보류 항목만 담는다. 보류 항목까지 더한 값은 어떤 칸에도 두지 않는다.
import { applyMarks, type EffectiveItem, type PriceMark } from './marks.ts';
import type { Candidate, Grade, PriceItem } from './schema.ts';

// 필수 항목인데 어느 줄도 가리키지 않는 것(개당 금액처럼 하객 수로 곱할 수 없는 것 등). 화면은 따로 보여 주기만 하고 더하지 않는다.
export type RequiredExtra = Pick<PriceItem, 'key' | 'label' | 'amountKrw' | 'amountMaxKrw' | 'unit' | 'grade'> & { needsCheck: boolean };

export type HeldItem = { key: string; label: string; amountKrw: number | null; amountMaxKrw: number | null; reason: string };

export type LineResult =
  | { status: 'computed'; label: string; amountKrw: number; minimumGuests?: number }
  | { status: 'held'; label: string; lineReason?: string; confirmedKrw: number; heldItems: HeldItem[]; missingKinds: ('rental' | 'meal')[] };

export type CandidatePricing = {
  lines: LineResult[];
  headline: { status: 'computed'; minKrw: number; maxKrw: number; heldLabels: string[] } | { status: 'held' };
  grade: Grade; // 줄이 가리키는 항목 가운데 가장 약한 등급. 줄이 없으면 모든 항목 기준
  needsCheckCount: number; // held 인 항목 수(줄이 가리키지 않는 항목도 센다)
  requiredNotInTotal: RequiredExtra[]; // 줄이 하나도 없으면 빈 목록(따로 둘 총액이 없다). needsCheck 는 표시를 적용한 뒤의 held
};

const REASON_NO_AMOUNT = '금액 미확인';
export const REASON_GUARANTEE_UNKNOWN = '하객 수가 조사 때보다 줄었고 보증 인원을 알 수 없습니다. 다시 조사해 주세요';
const REASON_UNKNOWN_ITEM = '항목을 찾을 수 없음';
const REASON_OPTIONAL = '선택 항목은 총액에 넣지 않음';
const REASON_UNIT_MISMATCH = '단위와 곱하는 방식이 맞지 않음';
const REASON_DUPLICATE = '같은 항목이 두 번 들어 있음';

type Multiplier = Candidate['totalLines'][number]['parts'][number]['multiplier'];

// 1인당 금액은 하객 수만큼, 한 번 내는 금액은 한 번만 더한다. per_item 은 개수를 알 수 없어 더하지 않는다.
function unitMatches(unit: EffectiveItem['unit'], multiplier: Multiplier): boolean {
  return (unit === 'per_person' && multiplier === 'guests') || (unit === 'per_event' && multiplier === 'once');
}

const GRADE_STRENGTH: Record<Grade, number> = { estimated: 0, republished: 1, original: 2 };
const REQUIRED_KINDS = ['rental', 'meal'] as const;

function weakestGrade(items: EffectiveItem[]): Grade {
  let weakest: Grade | null = null;
  for (const it of items) {
    if (weakest === null || GRADE_STRENGTH[it.grade] < GRADE_STRENGTH[weakest]) weakest = it.grade;
  }
  return weakest ?? 'estimated';
}

function priceLine(line: Candidate['totalLines'][number], byKey: Map<string, EffectiveItem>, guestCount: number, researchedGuests: number | null): LineResult {
  let confirmedKrw = 0;
  const heldItems: HeldItem[] = [];
  const heldKeys = new Set<string>();
  const seenKinds = new Set<string>();

  const hold = (key: string, it: EffectiveItem | undefined, reason: string) => {
    if (heldKeys.has(key)) return;
    heldKeys.add(key);
    heldItems.push({ key, label: it?.label ?? key, amountKrw: it?.amountKrw ?? null, amountMaxKrw: it?.amountMaxKrw ?? null, reason });
  };

  // 같은 항목을 두 번 가리키면(하한·상한으로 나눠도) 한 번도 더하지 않고 보류한다
  const counts = new Map<string, number>();
  for (const part of line.parts) counts.set(part.itemKey, (counts.get(part.itemKey) ?? 0) + 1);

  const items = line.parts.map((part) => byKey.get(part.itemKey));
  const halls = new Set(items.flatMap((it) => it?.hallKey ? [it.hallKey] : []));
  const seasons = new Set(items.flatMap((it) => it && it.season !== 'any' ? [it.season] : []));
  let lineReason: string | undefined;
  if (halls.size > 1 || seasons.size > 1) lineReason = '서로 다른 홀 또는 시기의 가격이 섞여 있습니다';
  // 보증 인원을 모르는 줄: 조사 때의 하객 수에서는 못 맞추는 보증 조건을 조사가 확인 필요로 표시했으므로 그 수 이상이면 그대로 계산한다.
  // 그보다 줄면 식대가 보증 인원 아래로 내려갈 수 있어 보류한다. 조사 때의 하객 수를 모르면 줄었는지 알 수 없으니 보류한다.
  else if (line.minimumGuests == null && (researchedGuests === null || guestCount < researchedGuests)) lineReason = REASON_GUARANTEE_UNKNOWN;
  if (lineReason) return { status: 'held', label: line.label, lineReason, confirmedKrw: 0, heldItems: [], missingKinds: [] };

  for (const part of line.parts) {
    const it = byKey.get(part.itemKey);
    if (!it) {
      hold(part.itemKey, undefined, REASON_UNKNOWN_ITEM);
      continue;
    }
    seenKinds.add(it.kind);
    if (counts.get(it.key)! > 1) {
      hold(it.key, it, REASON_DUPLICATE);
      continue;
    }
    if (it.role === 'optional') {
      hold(it.key, it, REASON_OPTIONAL);
      continue;
    }
    if (it.held) {
      hold(it.key, it, it.heldReason ?? REASON_NO_AMOUNT);
      continue;
    }
    // 검사(validateResult)는 이 조합을 통과시킨다. 결과 전체를 버리지 않고 이 줄만 계산하지 않는다.
    if (!unitMatches(it.unit, part.multiplier)) {
      hold(it.key, it, REASON_UNIT_MISMATCH);
      continue;
    }
    const amount = part.bound === 'low' ? it.amountKrw : (it.amountMaxKrw ?? it.amountKrw);
    if (amount === null) {
      hold(it.key, it, REASON_NO_AMOUNT);
      continue;
    }
    const quantity = it.kind === 'meal' ? Math.max(guestCount, line.minimumGuests ?? 0) : guestCount;
    confirmedKrw += part.multiplier === 'guests' ? amount * quantity : amount;
  }

  const missingKinds = REQUIRED_KINDS.filter((k) => !seenKinds.has(k));
  if (heldItems.length === 0 && missingKinds.length === 0) {
    const minimum = line.minimumGuests ?? 0;
    return {
      status: 'computed', label: line.label, amountKrw: confirmedKrw,
      ...(minimum > guestCount ? { minimumGuests: minimum } : {}),
    };
  }
  return { status: 'held', label: line.label, confirmedKrw, heldItems, missingKinds };
}

export function priceCandidate(c: Candidate, marks: PriceMark[], guestCount: number, researchedGuests: number | null = guestCount): CandidatePricing {
  if (!Number.isSafeInteger(guestCount) || guestCount < 1) throw new RangeError(`하객 수는 1 이상의 정수여야 함: ${guestCount}`);

  const items = applyMarks(c, marks);
  const byKey = new Map(items.map((it) => [it.key, it]));
  const lines = c.totalLines.map((line) => priceLine(line, byKey, guestCount, researchedGuests));

  const computed = lines.flatMap((l) => (l.status === 'computed' ? [l.amountKrw] : []));
  const headline: CandidatePricing['headline'] =
    computed.length === 0
      ? { status: 'held' }
      : {
          status: 'computed',
          minKrw: Math.min(...computed),
          maxKrw: Math.max(...computed),
          heldLabels: lines.filter((l) => l.status === 'held').map((l) => l.label),
        };

  const referenced = new Set(c.totalLines.flatMap((l) => l.parts.map((p) => p.itemKey)));
  const gradeItems = c.totalLines.length === 0 ? items : items.filter((it) => referenced.has(it.key));

  const requiredNotInTotal: RequiredExtra[] =
    c.totalLines.length === 0
      ? []
      : items
          .filter((it) => it.role === 'required' && !referenced.has(it.key))
          .map((it) => ({ key: it.key, label: it.label, amountKrw: it.amountKrw, amountMaxKrw: it.amountMaxKrw, unit: it.unit, grade: it.grade, needsCheck: it.held }));

  return {
    lines,
    headline,
    grade: weakestGrade(gradeItems),
    needsCheckCount: items.filter((it) => it.held).length,
    requiredNotInTotal,
  };
}
