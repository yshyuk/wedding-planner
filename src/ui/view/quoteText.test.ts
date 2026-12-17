import { describe, expect, it } from 'vitest';
import type { Quote, StageBudget } from '../../shared/budget.ts';
import {
  afterQuoteChange,
  allocationOverNote,
  budgetCells,
  canFillByRatio,
  clearFieldError,
  LINKED_REFUSAL,
  candidateRecordSummary,
  compareMatrix,
  confirmQuoteId,
  emptyQuoteForm,
  fieldErrorsFrom,
  latestQuoteFor,
  okKrw,
  linkTargetText,
  parseManwon,
  quoteFormOf,
  quoteOutcomeOf,
  quoteTotalText,
  sumItems,
  toPaidBody,
  toPaymentBody,
  toQuoteBody,
} from './quoteText';

const quote = (patch: Partial<Quote> = {}): Quote => ({
  id: 'q1',
  stageKey: 'venue',
  candidateId: null,
  vendorName: '업체',
  consultedAt: null,
  items: [],
  totalKrw: null,
  liked: '',
  disliked: '',
  memo: '',
  status: 'quoted',
  contractDate: null,
  contractAmountKrw: null,
  payments: [],
  updatedBy: 'u1',
  updatedAt: 1,
  ...patch,
});

const row = (patch: Partial<StageBudget> = {}): StageBudget => ({
  allocatedKrw: 20_000_000,
  contractedKrw: 0,
  availableKrw: 20_000_000,
  paidKrw: 0,
  overpaidKrw: 0,
  unpaidKrw: 0,
  over: false,
  ...patch,
});

describe('만 원 입력 (parseManwon)', () => {
  it('비었으면 null, 쉼표·소수 허용, 원 단위 정수로', () => {
    expect(parseManwon('')).toBeNull();
    expect(parseManwon('  ')).toBeNull();
    expect(parseManwon('1,500')).toBe(15_000_000);
    expect(parseManwon('6.6')).toBe(66_000);
    expect(parseManwon('0')).toBe(0);
  });

  it('숫자가 아니거나 음수면 NaN', () => {
    expect(parseManwon('abc')).toBeNaN();
    expect(parseManwon('-3')).toBeNaN();
  });

  it('보통의 십진수(소수 선택)만 받는다: 지수·16진수·부호·가운데 공백은 NaN', () => {
    for (const s of ['1e3', '0x10', '+5', '-0', '1 000', '1.', '.5', '1.2.3', 'Infinity', '٣']) expect(parseManwon(s), s).toBeNaN();
    expect(parseManwon(' 12.5 ')).toBe(125_000);
    expect(parseManwon('1,000,000')).toBe(10_000_000_000);
  });
});

describe('입력을 고치면 그 칸의 오류를 지운다 (clearFieldError)', () => {
  const errors = { vendorName: 'a', totalKrw: 'b', contractAmountKrw: 'c', contractDate: 'd', items: 'e', form: 'f' };
  it('입력 칸 이름과 오류 이름이 다른 칸도 맞춰 지운다', () => {
    expect(clearFieldError(errors, 'totalManwon')).toEqual({ vendorName: 'a', contractAmountKrw: 'c', contractDate: 'd', items: 'e', form: 'f' });
    expect(clearFieldError(errors, 'contractManwon')).not.toHaveProperty('contractAmountKrw');
    expect(clearFieldError(errors, 'vendorName')).not.toHaveProperty('vendorName');
    expect(clearFieldError(errors, 'items')).not.toHaveProperty('items');
  });
  it('상태를 바꾸면 계약 칸의 오류도 지운다', () => {
    expect(clearFieldError(errors, 'status')).toEqual({ vendorName: 'a', totalKrw: 'b', items: 'e', form: 'f' });
  });
  it('지울 것이 없으면 같은 객체를 돌려준다(다시 그리지 않게)', () => {
    const none = { vendorName: 'a' };
    expect(clearFieldError(none, 'memo')).toBe(none);
  });
});

describe('지울 수 없는 기록 안내', () => {
  it('확인 표시에 연결된 기록을 지우려 할 때의 글은 afterQuoteChange 와 같다', () => {
    expect(afterQuoteChange('linked_to_confirmation', true).error).toBe(LINKED_REFUSAL);
  });
});

describe('금액 상한 (okKrw)', () => {
  it('0 이상 1,000억 이하의 정수만', () => {
    expect(okKrw(0)).toBe(true);
    expect(okKrw(100_000_000_000)).toBe(true);
    expect(okKrw(100_000_000_001)).toBe(false);
    expect(okKrw(null)).toBe(false);
    expect(okKrw(Number.NaN)).toBe(false);
    expect(okKrw(1.5)).toBe(false);
  });
});

describe('확인 블록의 연결 기록 (confirmQuoteId)', () => {
  const draft = { candidateId: 'c1', quoteId: null as string | null, quoteChosen: false };
  const list = [quote({ id: 'old', candidateId: 'c1', consultedAt: '2026-12-01' }), quote({ id: 'new', candidateId: 'c1', consultedAt: '2026-12-20' })];

  it('기록 목록이 낡았거나 아직 없으면 옛 기록을 쓰지 않고 null', () => {
    expect(confirmQuoteId(draft, list, true)).toBeNull();
    expect(confirmQuoteId(draft, null, false)).toBeNull();
    expect(confirmQuoteId({ ...draft, quoteId: 'old', quoteChosen: true }, list, true)).toBeNull();
  });

  it('사용자가 고르기 전에는 지금 목록의 가장 최근 기록이 기본값(목록이 나중에 와도)', () => {
    expect(confirmQuoteId(draft, list, false)).toBe('new');
    expect(confirmQuoteId(draft, [], false)).toBeNull();
  });

  it('사용자가 고른 것(연결 안 함 포함)은 목록이 바뀌어도 그대로', () => {
    expect(confirmQuoteId({ ...draft, quoteId: 'old', quoteChosen: true }, list, false)).toBe('old');
    expect(confirmQuoteId({ ...draft, quoteId: null, quoteChosen: true }, list, false)).toBeNull();
  });
});

describe('항목 합계 (sumItems)', () => {
  it('이름과 정수 금액이 있는 줄만 더한다', () => {
    expect(
      sumItems([
        { label: '대관료', amountKrw: 5_000_000 },
        { label: '  ', amountKrw: 1_000_000 },
        { label: '식대', amountKrw: 10_000_000 },
        { label: '꽃', amountKrw: null },
      ]),
    ).toBe(15_000_000);
  });

  it('맞는 줄이 없으면 null', () => {
    expect(sumItems([])).toBeNull();
    expect(sumItems([{ label: '', amountKrw: null }])).toBeNull();
    expect(sumItems([{ label: '식대', amountKrw: Number.NaN }])).toBeNull();
  });

  it('정수가 아니거나 음수인 금액은 세지 않는다', () => {
    expect(sumItems([{ label: 'a', amountKrw: 1.5 }, { label: 'b', amountKrw: -1 }, { label: 'c', amountKrw: 0 }])).toBe(0);
  });
});

describe('기록 카드의 견적 합계 (quoteTotalText)', () => {
  it('업체가 말한 합계가 있으면 그것', () => {
    expect(quoteTotalText(quote({ totalKrw: 15_000_000 }))).toEqual({ text: '견적 합계 1,500만', note: null });
  });

  it('업체 합계가 없으면 항목 합계라고 밝힌다', () => {
    expect(quoteTotalText(quote({ items: [{ label: 'a', amountKrw: 3_000_000 }, { label: 'b', amountKrw: 2_000_000 }] }))).toEqual({
      text: '항목 합계 500만',
      note: null,
    });
  });

  it('둘 다 있고 같으면 업체 합계 하나만', () => {
    expect(quoteTotalText(quote({ totalKrw: 5_000_000, items: [{ label: 'a', amountKrw: 5_000_000 }] }))).toEqual({
      text: '견적 합계 500만',
      note: null,
    });
  });

  it('둘 다 있고 다르면 둘 다와 "항목 합계와 다름"', () => {
    expect(quoteTotalText(quote({ totalKrw: 15_000_000, items: [{ label: 'a', amountKrw: 14_000_000 }] }))).toEqual({
      text: '견적 합계 1,500만 · 항목 합계 1,400만',
      note: '항목 합계와 다름',
    });
  });

  it('아무 금액도 없으면 null', () => {
    expect(quoteTotalText(quote())).toBeNull();
  });
});

describe('예산 칸 글 (budgetCells)', () => {
  it('예시 3: 계약 직후와 계약금 송금 후', () => {
    expect(budgetCells(row({ contractedKrw: 15_000_000, availableKrw: 5_000_000, unpaidKrw: 15_000_000 }))).toEqual({
      allocated: '2,000만',
      contracted: '1,500만',
      available: '500만',
      paid: '0원',
      unpaid: '1,500만',
      over: false,
      overpaid: null,
      note: null,
    });
    expect(budgetCells(row({ contractedKrw: 15_000_000, availableKrw: 5_000_000, paidKrw: 3_000_000, unpaidKrw: 12_000_000 }))).toMatchObject({
      available: '500만',
      paid: '300만',
      unpaid: '1,200만',
    });
  });

  it('배분이 없으면 배분·가용은 "—"', () => {
    expect(budgetCells(row({ allocatedKrw: null, availableKrw: null, contractedKrw: 1_000_000, unpaidKrw: 1_000_000 }))).toMatchObject({
      allocated: '—',
      available: '—',
      contracted: '100만',
    });
  });

  it('초과는 "초과 500만"', () => {
    expect(budgetCells(row({ contractedKrw: 25_000_000, availableKrw: -5_000_000, unpaidKrw: 25_000_000, over: true }))).toMatchObject({
      available: '초과 500만',
      over: true,
    });
  });

  it('더 냈으면 "더 냄 30만"', () => {
    expect(budgetCells(row({ contractedKrw: 1_000_000, availableKrw: 19_000_000, paidKrw: 1_300_000, unpaidKrw: 0, overpaidKrw: 300_000 }))).toMatchObject({
      unpaid: '0원',
      overpaid: '30만',
    });
  });

  it('합계 줄: 가용은 남았지만 초과한 단계가 있으면 알린다', () => {
    expect(budgetCells(row({ availableKrw: 5_000_000, over: true }))).toMatchObject({
      available: '500만',
      over: true,
      note: '초과한 단계가 있습니다',
    });
  });
});

describe('배분 합계와 전체 예산 (allocationOverNote)', () => {
  it('배분 합계가 전체 예산보다 많을 때만', () => {
    expect(allocationOverNote(50_000_000, 60_000_000)).toBe('배분 합계가 전체 예산보다 많습니다');
    expect(allocationOverNote(50_000_000, 50_000_000)).toBeNull();
    expect(allocationOverNote(null, 60_000_000)).toBeNull();
    expect(allocationOverNote(50_000_000, null)).toBeNull();
  });
});

describe('[비율로 채우기] 보이는 때 (canFillByRatio)', () => {
  it('전체 예산이 있고 빈 배분이 있을 때', () => {
    expect(canFillByRatio(50_000_000, [row(), row({ allocatedKrw: null })])).toBe(true);
    expect(canFillByRatio(50_000_000, [row()])).toBe(false);
    expect(canFillByRatio(null, [row({ allocatedKrw: null })])).toBe(false);
  });
});

describe('확인 표시에 연결할 기록 (latestQuoteFor)', () => {
  it('그 후보의 기록 중 상담일 최근, 같으면 고친 시각 최근', () => {
    const qs = [
      quote({ id: 'a', candidateId: 'c1', consultedAt: '2026-12-01', updatedAt: 5 }),
      quote({ id: 'b', candidateId: 'c1', consultedAt: '2026-12-20', updatedAt: 1 }),
      quote({ id: 'c', candidateId: 'c1', consultedAt: '2026-12-20', updatedAt: 3 }),
      quote({ id: 'd', candidateId: 'c2', consultedAt: '2027-01-01', updatedAt: 9 }),
      quote({ id: 'e', candidateId: null, consultedAt: '2027-01-01', updatedAt: 9 }),
    ];
    expect(latestQuoteFor(qs, 'c1')?.id).toBe('c');
  });

  it('상담일 없는 기록은 뒤로, 모두 없으면 고친 시각', () => {
    expect(
      latestQuoteFor(
        [quote({ id: 'a', candidateId: 'c1', consultedAt: null, updatedAt: 9 }), quote({ id: 'b', candidateId: 'c1', consultedAt: '2026-01-01', updatedAt: 1 })],
        'c1',
      )?.id,
    ).toBe('b');
    expect(
      latestQuoteFor(
        [quote({ id: 'a', candidateId: 'c1', updatedAt: 1 }), quote({ id: 'b', candidateId: 'c1', updatedAt: 2 })],
        'c1',
      )?.id,
    ).toBe('b');
  });

  it('그 후보의 기록이 없으면 null', () => {
    expect(latestQuoteFor([quote({ candidateId: 'c2' })], 'c1')).toBeNull();
  });
});

describe('연결 기록 글 (linkTargetText)', () => {
  it('상담일 또는 "날짜 없음" · 상태', () => {
    expect(linkTargetText(quote({ consultedAt: '2026-12-20', status: 'quoted' }))).toBe('2026-12-20 · 견적 받음');
    expect(linkTargetText(quote({ status: 'planned' }))).toBe('날짜 없음 · 상담 예정');
  });
});

describe('후보 카드의 기록 요약 (candidateRecordSummary)', () => {
  it('개수와 가장 최근 기록의 상태·날짜', () => {
    expect(
      candidateRecordSummary([
        quote({ id: 'a', candidateId: 'c1', consultedAt: '2026-12-01', status: 'planned' }),
        quote({ id: 'b', candidateId: 'c1', consultedAt: '2026-12-20', status: 'contracted' }),
      ], 'c1'),
    ).toBe('우리 기록 2 · 최근 계약 (2026-12-20)');
    expect(candidateRecordSummary([quote({ candidateId: 'c1' })], 'c1')).toBe('우리 기록 1 · 최근 견적 받음 (날짜 없음)');
    expect(candidateRecordSummary([], 'c1')).toBeNull();
  });
});

describe('나란히 보기 (compareMatrix)', () => {
  it('업체는 열, 항목 이름(앞뒤 공백 무시, 정확히 같은 것)은 행, 없으면 "—"', () => {
    const m = compareMatrix([
      quote({ id: 'a', vendorName: 'A홀', items: [{ label: '대관료', amountKrw: 5_000_000 }, { label: '식대 ', amountKrw: 66_000 }], totalKrw: 20_000_000 }),
      quote({ id: 'b', vendorName: 'B홀', items: [{ label: ' 식대', amountKrw: 70_000 }, { label: '꽃장식', amountKrw: 1_000_000 }] }),
    ]);
    expect(m.vendors).toEqual([
      { id: 'a', name: 'A홀' },
      { id: 'b', name: 'B홀' },
    ]);
    expect(m.rows).toEqual([
      { label: '대관료', cells: ['500만', '—'] },
      { label: '식대', cells: ['6.6만', '7만'] },
      { label: '꽃장식', cells: ['—', '100만'] },
    ]);
    expect(m.totals).toEqual(['견적 합계 2,000만 · 항목 합계 506.6만', '항목 합계 107만']);
  });

  it('한 업체에 같은 이름이 둘이면 더하지 않고 나란히 적는다', () => {
    const m = compareMatrix([quote({ items: [{ label: '식대', amountKrw: 66_000 }, { label: '식대', amountKrw: 70_000 }] })]);
    expect(m.rows).toEqual([{ label: '식대', cells: ['6.6만 / 7만'] }]);
  });

  it('합계가 없으면 "—"', () => {
    expect(compareMatrix([quote()]).totals).toEqual(['—']);
  });
});

describe('변경 뒤 상태 (quoteOutcomeOf, afterQuoteChange)', () => {
  it('오류 응답을 결과로 바꾼다', () => {
    expect(quoteOutcomeOf(409, 'linked_to_confirmation')).toBe('linked_to_confirmation');
    expect(quoteOutcomeOf(409, 'conflict')).toBe('conflict');
    expect(quoteOutcomeOf(404, 'Not Found')).toBe('not_found');
    expect(quoteOutcomeOf(500, null)).toBe('failed');
    expect(quoteOutcomeOf(null, null)).toBe('failed');
  });

  it('저장됐는데 다시 불러오지 못하면 숫자를 숨긴다', () => {
    expect(afterQuoteChange('saved', true)).toEqual({ notice: null, error: null, stale: false });
    expect(afterQuoteChange('saved', false)).toEqual({ notice: '저장은 됐지만 새로 불러오지 못했습니다', error: null, stale: true });
  });

  it('저장 실패·확인 표시 연결은 서버가 그대로이므로 숨기지 않는다', () => {
    expect(afterQuoteChange('failed', false)).toEqual({ notice: null, error: '저장하지 못했습니다. 다시 시도해 주세요', stale: false });
    expect(afterQuoteChange('linked_to_confirmation', false)).toEqual({
      notice: null,
      error: '확인 표시에 연결된 기록은 지울 수 없습니다',
      stale: false,
    });
  });

  it('그 사이 바뀌었거나 지워졌으면 새로 불러온다', () => {
    expect(afterQuoteChange('conflict', true)).toEqual({ notice: '그 사이 다른 곳에서 바뀌었습니다. 새로 불러옵니다', error: null, stale: false });
    expect(afterQuoteChange('conflict', false)).toEqual({
      notice: '그 사이 다른 곳에서 바뀌었습니다. 새로 불러오지 못했습니다',
      error: null,
      stale: true,
    });
    expect(afterQuoteChange('not_found', true)).toEqual({ notice: '그 사이 지워졌습니다. 새로 불러옵니다', error: null, stale: false });
  });
});

describe('기록 입력 → 보낼 본문 (toQuoteBody)', () => {
  it('새 기록: 빈 줄은 빼고, 만 원을 원으로', () => {
    const f = {
      ...emptyQuoteForm(),
      vendorName: ' 더채플 ',
      consultedAt: '2026-12-20',
      items: [
        { label: '대관료', manwon: '500' },
        { label: '', manwon: '' },
      ],
      totalManwon: '1,500',
      liked: '좋음',
    };
    expect(toQuoteBody(f, { fixedVendor: false })).toEqual({
      ok: true,
      body: {
        vendorName: '더채플',
        consultedAt: '2026-12-20',
        items: [{ label: '대관료', amountKrw: 5_000_000 }],
        totalKrw: 15_000_000,
        liked: '좋음',
        disliked: '',
        memo: '',
        status: 'planned',
      },
    });
  });

  it('후보에 붙은 기록은 업체 이름을 보내지 않는다', () => {
    const r = toQuoteBody({ ...emptyQuoteForm(), vendorName: '' }, { fixedVendor: true });
    expect(r.ok && 'vendorName' in r.body).toBe(false);
    expect(r.ok).toBe(true);
  });

  it('업체 이름이 없으면 그 칸에 오류', () => {
    expect(toQuoteBody(emptyQuoteForm(), { fixedVendor: false })).toEqual({ ok: false, errors: { vendorName: '업체 이름을 넣어 주세요' } });
  });

  it('항목 줄은 이름과 금액이 함께 있어야 한다', () => {
    const r = toQuoteBody({ ...emptyQuoteForm(), vendorName: 'A', items: [{ label: '식대', manwon: '' }, { label: '', manwon: '3' }, { label: 'x', manwon: 'abc' }] }, { fixedVendor: false });
    expect(r).toEqual({ ok: false, errors: { items: '항목마다 이름과 금액(만 원)을 함께 넣어 주세요' } });
  });

  it('계약이면 계약일과 계약 금액이 있어야 한다', () => {
    expect(toQuoteBody({ ...emptyQuoteForm(), vendorName: 'A', status: 'contracted' }, { fixedVendor: false })).toEqual({
      ok: false,
      errors: { contractDate: '계약일을 넣어 주세요', contractAmountKrw: '계약 금액을 넣어 주세요' },
    });
    expect(
      toQuoteBody({ ...emptyQuoteForm(), vendorName: 'A', status: 'contracted', contractDate: '2026-12-20', contractManwon: '1500' }, { fixedVendor: false }),
    ).toMatchObject({ ok: true, body: { status: 'contracted', contractDate: '2026-12-20', contractAmountKrw: 15_000_000 } });
  });

  it('계약이 아니면 계약 칸은 보내지 않는다(저장된 값을 지우지 않는다)', () => {
    const r = toQuoteBody({ ...emptyQuoteForm(), vendorName: 'A', status: 'rejected', contractDate: '2026-12-20', contractManwon: '1500' }, { fixedVendor: false });
    expect(r.ok && ('contractDate' in r.body || 'contractAmountKrw' in r.body)).toBe(false);
  });

  it('업체가 말한 합계가 숫자가 아니면 오류', () => {
    expect(toQuoteBody({ ...emptyQuoteForm(), vendorName: 'A', totalManwon: '많이' }, { fixedVendor: false })).toEqual({
      ok: false,
      errors: { totalKrw: '0 이상의 숫자(만 원)로 넣어 주세요' },
    });
  });
});

describe('저장된 기록 → 입력 (quoteFormOf)', () => {
  it('원을 만 원 글로', () => {
    const f = quoteFormOf(
      quote({ vendorName: 'A', consultedAt: '2026-12-20', items: [{ label: '식대', amountKrw: 66_000 }], totalKrw: 15_000_000, status: 'contracted', contractDate: '2026-12-21', contractAmountKrw: 15_000_000 }),
    );
    expect(f).toMatchObject({
      vendorName: 'A',
      consultedAt: '2026-12-20',
      items: [{ label: '식대', manwon: '6.6' }],
      totalManwon: '1500',
      status: 'contracted',
      contractDate: '2026-12-21',
      contractManwon: '1500',
    });
  });
});

describe('서버의 400 을 칸별 글로 (fieldErrorsFrom)', () => {
  it('첫 경로 이름으로 칸을 고른다', () => {
    expect(
      fieldErrorsFrom([
        { path: ['contractAmountKrw'], message: 'contracted needs contractAmountKrw' },
        { path: ['items', 0, 'label'], message: 'too small' },
        { path: ['unknownThing'], message: 'x' },
      ]),
    ).toEqual({
      contractAmountKrw: '계약 금액을 확인해 주세요',
      items: '견적 항목을 확인해 주세요',
      form: '입력한 값을 확인해 주세요',
    });
  });

  it('모양이 다르면 폼 전체 오류 하나', () => {
    expect(fieldErrorsFrom('nope')).toEqual({ form: '입력한 값을 확인해 주세요' });
  });
});

describe('지급 줄 (toPaymentBody, toPaidBody)', () => {
  it('예정 금액은 꼭, 예정일은 비워도 된다', () => {
    expect(toPaymentBody({ kind: 'deposit', plannedManwon: '300', plannedDate: '' })).toEqual({
      ok: true,
      body: { kind: 'deposit', plannedKrw: 3_000_000, plannedDate: null },
    });
    expect(toPaymentBody({ kind: 'balance', plannedManwon: '', plannedDate: '2027-03-01' })).toEqual({
      ok: false,
      errors: { plannedKrw: '예정 금액(만 원)을 넣어 주세요' },
    });
  });

  it('[보냈어요]: 실제 지급액과 지급일 둘 다', () => {
    expect(toPaidBody({ manwon: '300', date: '2026-12-21' })).toEqual({ ok: true, body: { paidKrw: 3_000_000, paidDate: '2026-12-21' } });
    expect(toPaidBody({ manwon: '', date: '' })).toEqual({
      ok: false,
      errors: { paidKrw: '보낸 금액(만 원)을 넣어 주세요', paidDate: '보낸 날을 넣어 주세요' },
    });
  });
});
