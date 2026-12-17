// 사용자가 가격 항목에 붙이거나 푼 "확인 필요" 표시와, 그 표시를 조사 결과에 적용하는 규칙.
// 표시는 "어느 홀의, 어떤 조건의, 어떤 항목이, 얼마"에 묶인다(설계서 §6.3).
import type { UserId } from '../types.ts';
import type { Candidate, ItemKind, PriceItem, Season } from './schema.ts';

export type PriceMark = {
  id: string;
  hallName: string;
  unit: PriceItem['unit'] | null;
  kind: ItemKind;
  season: Season;
  condition: string; // 표시할 때 항목의 condition 글 그대로. 없으면 ''
  label: string; // 표시할 때 항목의 이름(markLabelOf). '' 이면 이름을 저장하기 전의 표시라 어떤 항목에도 맞지 않는다
  amountKrw: number | null;
  amountMaxKrw: number | null;
  mark: 'confirmed' | 'needs_check';
  note: string;
  quoteId: string | null;
  userId: UserId;
  createdAt: number;
};

// 총액 계산이 보는 항목. held 면 그 항목은 총액에 들어가지 않는다.
export type EffectiveItem = PriceItem & {
  held: boolean;
  heldReason: string | null;
  appliedMark: PriceMark | null;
  previousConfirmation: PriceMark | null;
};

const REASON_MARKED = '직접 표시함';
const REASON_AMOUNT_CHANGED = '이전에 확인한 금액과 다름';
const REASON_CONDITION_CHANGED = '이전에 확인한 조건과 다름';
const REASON_LABEL_CHANGED = '이전에 확인한 항목과 다름';

type Slot = { hallName: string; kind: ItemKind; season: Season };
type Amount = { amountKrw: number | null; amountMaxKrw: number | null };
type Group = Amount & { unit: PriceItem['unit'] | null; condition: string; label: string };

// 표시는 사용자가 본 홀 이름 그대로 저장되므로, 비교할 때 양쪽을 이것으로 맞춘다.
export function normalizeHallName(name: string): string {
  return name.replace(/\s+/g, '').toLowerCase();
}

// 조건 글(예: '토요일 저녁')도 같은 방식으로 맞춘다.
export function normalizeCondition(s: string): string {
  return s.replace(/\s+/g, '').toLowerCase();
}

// 항목이 놓인 큰 자리(홀·항목 종류·시기). 업체 전체 항목(hallKey 없음)은 홀 이름이 ''.
// 홀 이름으로 홀을 가릴 수 없으면(못 찾음, 정규화하면 빈 이름, 다른 홀과 같은 이름) '#<hallKey>' 로 자리를 잡아
// 다른 홀이나 업체 전체 표시와 섞이지 않게 한다.
export function slotOf(c: Candidate, item: PriceItem): Slot {
  if (item.hallKey === null) return { hallName: '', kind: item.kind, season: item.season };
  const hall = c.halls.find((h) => h.key === item.hallKey);
  const name = hall ? normalizeHallName(hall.name) : '';
  const ambiguous = name === '' || c.halls.some((h) => h.key !== item.hallKey && normalizeHallName(h.name) === name);
  return { hallName: ambiguous ? `#${item.hallKey}` : name, kind: item.kind, season: item.season };
}

const slotId = (s: Slot) => JSON.stringify([s.hallName, s.kind, s.season]);
// 큰 자리 안에서 표시를 묶는 단위: 조건 글 + 금액(하한·상한) + 항목 이름.
// 이름이 빈 표시는 어떤 항목의 묶음과도 같아지지 않게 null 로 둔다(항목 쪽은 markLabelOf 가 늘 빈 이름을 피한다).
const groupId = (g: Group) => {
  const label = normalizeCondition(g.label);
  return JSON.stringify([g.unit, normalizeCondition(g.condition), g.amountKrw, g.amountMaxKrw, label === '' ? null : label]);
};

// 표시에 저장하는 항목 이름. 보통은 항목의 label 그대로이고, 이름이 비었거나 같은 자리·조건·금액에
// 이름이 같은(정규화해서) 항목이 또 있으면 '#<key>' 로 그 항목만 가리킨다(slotOf 의 '#<hallKey>' 와 같은 방식).
export function markLabelOf(c: Candidate, item: PriceItem): string {
  const name = normalizeCondition(item.label);
  if (name === '') return `#${item.key}`;
  const sid = slotId(slotOf(c, item));
  const gid = groupId(item);
  const twin = c.priceItems.some((p) => p.key !== item.key && slotId(slotOf(c, p)) === sid && groupId(p) === gid);
  return twin ? `#${item.key}` : item.label;
}

// 표시는 지우지 않고 쌓인다. 같은 자리·같은 조건·같은 금액·같은 항목 이름에서는 가장 나중 표시(createdAt 이 크고, 같으면 배열 뒤)가 그 묶음의 상태다.
// 규칙(항목마다):
// 1. 자기 조건·금액에 맞는 표시가 있으면 그것을 따른다(확인이면 모델의 확인 필요를 덮는다).
// 2. 없고, 같은 큰 자리에 지금 어느 항목에도 맞지 않는 확인(떠 있는 확인)이 있으면 보류하고 그 확인을 보여 준다.
//    금액이 다르면 "이전에 확인한 금액과 다름", 금액은 같고 조건 글이 다르면 "이전에 확인한 조건과 다름",
//    금액·조건 글은 같고 항목 이름만 다르면 "이전에 확인한 항목과 다름".
// 3. 그 밖에는 모델이 적은 대로.
export function applyMarks(c: Candidate, marks: PriceMark[]): EffectiveItem[] {
  // 순번(배열 위치)은 createdAt 이 같을 때 뒤의 것을 고르는 데 쓴다.
  type Ranked = { mark: PriceMark; order: number };
  const later = (a: Ranked | undefined, b: Ranked) =>
    a === undefined || b.mark.createdAt > a.mark.createdAt || (b.mark.createdAt === a.mark.createdAt && b.order > a.order) ? b : a;

  // 큰 자리 → (조건·금액·이름) 묶음 → 그 묶음의 가장 나중 표시
  const latest = new Map<string, Map<string, Ranked>>();
  marks.forEach((mark, order) => {
    const sid = slotId({ hallName: normalizeHallName(mark.hallName), kind: mark.kind, season: mark.season });
    let groups = latest.get(sid);
    if (!groups) latest.set(sid, (groups = new Map()));
    const gid = groupId(mark);
    groups.set(gid, later(groups.get(gid), { mark, order }));
  });

  const slots = c.priceItems.map((p) => slotId(slotOf(c, p)));
  const itemGroups = c.priceItems.map((p) => groupId({ ...p, label: markLabelOf(c, p) }));
  const applied = new Set(c.priceItems.map((_, i) => JSON.stringify([slots[i], itemGroups[i]])));

  // 큰 자리마다 가장 나중의 떠 있는 확인. 묶음의 마지막 표시가 확인 필요면 이전 확인으로 치지 않는다.
  const orphaned = new Map<string, Ranked>();
  for (const [sid, groups] of latest) {
    for (const [gid, r] of groups) {
      if (r.mark.mark !== 'confirmed' || applied.has(JSON.stringify([sid, gid]))) continue;
      orphaned.set(sid, later(orphaned.get(sid), r));
    }
  }

  return c.priceItems.map((p, i) => {
    const group = latest.get(slots[i]);
    const exact = group?.get(itemGroups[i])?.mark;
    // A legacy hold still applies until explicitly reviewed. A legacy confirmation never releases a price.
    const legacy = group?.get(groupId({ ...p, unit: null, label: markLabelOf(c, p) }))?.mark;
    const own = exact ?? (legacy?.mark === 'needs_check' ? legacy : undefined);
    if (own) {
      const held = own.mark === 'needs_check';
      return { ...p, held, heldReason: held ? (own.note.trim() ? own.note : REASON_MARKED) : null, appliedMark: own, previousConfirmation: null };
    }

    const previous = orphaned.get(slots[i])?.mark;
    if (previous) {
      const sameAmount = previous.amountKrw === p.amountKrw && previous.amountMaxKrw === p.amountMaxKrw;
      const sameCondition = normalizeCondition(previous.condition) === normalizeCondition(p.condition);
      const heldReason = !sameAmount ? REASON_AMOUNT_CHANGED : !sameCondition ? REASON_CONDITION_CHANGED : previous.unit !== p.unit ? '확인 당시 단위와 다르거나 단위 미상' : REASON_LABEL_CHANGED;
      return { ...p, held: true, heldReason, appliedMark: null, previousConfirmation: previous };
    }

    return { ...p, held: p.needsCheck, heldReason: p.checkReason, appliedMark: null, previousConfirmation: null };
  });
}
