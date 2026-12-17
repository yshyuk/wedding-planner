// 기록 하나를 넣거나 고치는 입력. 금액은 만 원 단위로 받는다(설정 화면의 전체 예산과 같은 규칙).
// "항목 합계"는 줄에서 계산해 보여 주기만 하고(sumItems), 저장하는 합계는 업체가 말한 합계(totalKrw, 선택)다.
// 후보에서 연 기록은 업체 이름을 바꾸지 않는다(서버가 후보 이름으로 채운다). 후보 연결(candidateId)은 나중에 바꾸지 않는다.
import { useState, type FormEvent, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { X } from 'lucide-react';
import { formatManwon } from '../../shared/money.ts';
import { QUOTE_STATUSES, type Quote, type QuoteStatus } from '../../shared/budget.ts';
import { kstDate } from '../../shared/time.ts';
import { endpoints } from '@/ui/api';
import { buttonClass, ErrorText, inputClass } from '@/ui/pages/parts';
import {
  clearFieldError,
  emptyQuoteForm,
  formItems,
  parseManwon,
  QUOTE_STATUS_LABEL,
  quoteFormOf,
  sumItems,
  toQuoteBody,
  type FieldErrors,
  type QuoteForm as Form,
} from '@/ui/view/quoteText';
import type { QuoteRecords } from './useQuoteRecords';

const MAX_ITEMS = 50; // routes/quotes.ts 와 같은 값
const TEXT_MAX = 2000;

type Props = {
  records: QuoteRecords;
  // 새 기록(후보에서 열었으면 candidate) 또는 고칠 기록
  target: { kind: 'new'; candidate: { id: string; name: string } | null } | { kind: 'edit'; quote: Quote };
};

function Field({ label, htmlFor, error, hint, children }: { label: string; htmlFor?: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-stone-700">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs text-stone-500">{hint}</p>}
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}

// 만 원 입력 옆에 읽은 금액을 보여 준다
function manwonHint(s: string): string | undefined {
  const krw = parseManwon(s);
  return krw === null || Number.isNaN(krw) ? undefined : formatManwon(krw);
}

export default function QuoteForm({ records, target }: Props) {
  const [form, setForm] = useState<Form>(() => (target.kind === 'edit' ? quoteFormOf(target.quote) : emptyQuoteForm()));
  const [errors, setErrors] = useState<FieldErrors>({});
  const id = target.kind === 'edit' ? target.quote.id : `new-${target.candidate?.id ?? 'none'}`;
  const fixedVendor = target.kind === 'edit' ? target.quote.candidateId !== null : target.candidate !== null;
  const vendorShown = target.kind === 'edit' ? target.quote.vendorName : (target.candidate?.name ?? '');

  // 칸을 고치면 그 칸의 오류는 지운다(고친 뒤에도 옛 오류가 남아 있지 않게)
  const touched = (key: keyof Form) => setErrors((e) => clearFieldError(e, key));
  const set = <K extends keyof Form>(key: K, v: Form[K]) => {
    touched(key);
    setForm((f) => ({ ...f, [key]: v }));
  };
  const setLine = (i: number, patch: Partial<Form['items'][number]>) => {
    touched('items');
    setForm((f) => ({ ...f, items: f.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));
  };

  const setStatus = (status: QuoteStatus) => {
    touched('status');
    setForm((f) => ({
      ...f,
      status,
      // 계약으로 바꿀 때 계약일이 비어 있으면 오늘(KST)
      contractDate: status === 'contracted' && f.contractDate === '' ? kstDate(Date.now()) : f.contractDate,
    }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = toQuoteBody(form, { fixedVendor });
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    setErrors({});
    const res = await records.change(() =>
      target.kind === 'new'
        ? endpoints.createQuote(records.stageKey, { ...r.body, candidateId: target.candidate?.id ?? null })
        : endpoints.changeQuote(target.quote.id, r.body),
    );
    if (res.outcome === 'invalid') setErrors(res.errors);
  }

  const itemSum = sumItems(formItems(form));
  const contracted = form.status === 'contracted';

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl bg-stone-50 p-4 ring-1 ring-stone-200" aria-label={target.kind === 'new' ? '기록 추가' : '기록 고치기'}>
      <p className="text-sm font-semibold">{target.kind === 'new' ? '기록 추가' : '기록 고치기'}</p>

      {fixedVendor ? (
        <div className="space-y-1">
          <p className="text-sm font-medium text-stone-700">업체 이름</p>
          <p className="text-sm break-words">{vendorShown}</p>
          <p className="text-xs text-stone-500">조사 후보에 붙은 기록입니다. 이름은 후보 이름을 씁니다.</p>
        </div>
      ) : (
        <Field label="업체 이름" htmlFor={`${id}-vendor`} error={errors.vendorName}>
          <input id={`${id}-vendor`} value={form.vendorName} maxLength={100} onChange={(e) => set('vendorName', e.target.value)} className={inputClass} />
        </Field>
      )}

      <Field label="상태" error={errors.status}>
        <div role="radiogroup" aria-label="상태" className="grid grid-cols-4 gap-1 rounded-lg bg-stone-100 p-1">
          {QUOTE_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              role="radio"
              aria-checked={form.status === st}
              onClick={() => setStatus(st)}
              className={clsx('min-h-11 rounded-md text-xs', form.status === st ? 'bg-white font-semibold text-teal-800 shadow-sm' : 'text-stone-600')}
            >
              {QUOTE_STATUS_LABEL[st]}
            </button>
          ))}
        </div>
      </Field>

      <Field label="상담일" htmlFor={`${id}-consulted`} error={errors.consultedAt}>
        <input id={`${id}-consulted`} type="date" value={form.consultedAt} onChange={(e) => set('consultedAt', e.target.value)} className={inputClass} />
      </Field>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-stone-700">견적 항목 (만 원)</legend>
        {form.items.map((line, i) => (
          <div key={i} className="flex items-start gap-2">
            <input
              aria-label={`항목 ${i + 1} 이름`}
              placeholder="항목 이름"
              value={line.label}
              maxLength={100}
              onChange={(e) => setLine(i, { label: e.target.value })}
              className={clsx(inputClass, 'min-w-0 flex-[3]')}
            />
            <input
              aria-label={`항목 ${i + 1} 금액 (만 원)`}
              placeholder="만 원"
              inputMode="decimal"
              value={line.manwon}
              onChange={(e) => setLine(i, { manwon: e.target.value })}
              className={clsx(inputClass, 'min-w-0 flex-[2]')}
            />
            <button
              type="button"
              aria-label={`항목 ${i + 1} 빼기`}
              onClick={() => set('items', form.items.filter((_, j) => j !== i))}
              className="flex size-11 shrink-0 items-center justify-center text-stone-400"
            >
              <X size={18} aria-hidden />
            </button>
          </div>
        ))}
        {form.items.length < MAX_ITEMS && (
          <button type="button" onClick={() => set('items', [...form.items, { label: '', manwon: '' }])} className={buttonClass('secondary')}>
            항목 추가
          </button>
        )}
        <p className="text-sm text-stone-700">항목 합계 {itemSum === null ? '—' : formatManwon(itemSum)}</p>
        {errors.items && <ErrorText>{errors.items}</ErrorText>}
      </fieldset>

      <Field label="업체가 말한 합계 (만 원, 선택)" htmlFor={`${id}-total`} error={errors.totalKrw} hint={manwonHint(form.totalManwon)}>
        <input id={`${id}-total`} inputMode="decimal" value={form.totalManwon} onChange={(e) => set('totalManwon', e.target.value)} className={inputClass} />
      </Field>

      {contracted && (
        <div className="space-y-4 rounded-lg bg-white p-3 ring-1 ring-teal-200">
          <Field label="계약일" htmlFor={`${id}-cdate`} error={errors.contractDate}>
            <input id={`${id}-cdate`} type="date" value={form.contractDate} onChange={(e) => set('contractDate', e.target.value)} className={inputClass} />
          </Field>
          <Field label="계약 금액 (만 원)" htmlFor={`${id}-camount`} error={errors.contractAmountKrw} hint={manwonHint(form.contractManwon)}>
            <input id={`${id}-camount`} inputMode="decimal" value={form.contractManwon} onChange={(e) => set('contractManwon', e.target.value)} className={inputClass} />
          </Field>
          <p className="text-xs text-stone-500">계약금·잔금 같은 지급 일정은 저장한 뒤 기록 카드에서 넣습니다.</p>
        </div>
      )}

      {(
        [
          ['liked', '좋았던 점'],
          ['disliked', '아쉬웠던 점'],
          ['memo', '메모'],
        ] as const
      ).map(([key, label]) => (
        <Field key={key} label={label} htmlFor={`${id}-${key}`} error={errors[key]}>
          <textarea id={`${id}-${key}`} rows={2} maxLength={TEXT_MAX} value={form[key]} onChange={(e) => set(key, e.target.value)} className={inputClass} />
        </Field>
      ))}

      {errors.form && <ErrorText>{errors.form}</ErrorText>}
      {/* 저장 실패는 입력 바로 아래에 보인다(후보 카드 안에서 연 입력은 목록과 멀다). 입력이 열려 있는 동안 목록은 같은 글을 보이지 않는다. */}
      {records.error && <ErrorText>{records.error}</ErrorText>}
      <div className="flex gap-2">
        <button type="submit" disabled={records.busy} className={buttonClass('primary')}>
          {records.busy ? '저장 중...' : '저장'}
        </button>
        <button type="button" disabled={records.busy} onClick={() => records.setEditing(null)} className={buttonClass('secondary')}>
          취소
        </button>
      </div>
    </form>
  );
}
