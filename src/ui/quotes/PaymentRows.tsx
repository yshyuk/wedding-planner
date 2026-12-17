// 계약 기록의 지급 일정. 줄마다 종류·예정 금액·예정일, 보낸 줄은 실제 지급액·지급일과 [되돌리기].
// [보냈어요]는 줄 안에 입력을 연다: 실제 지급액(기본값 예정 금액), 지급일(기본값 오늘, KST).
// 한 번에 하나의 입력만 연다. 저장은 기록 목록의 change 로 보내고, 그 뒤 기록과 예산을 함께 다시 불러온다.
import { useState } from 'react';
import { clsx } from 'clsx';
import { formatManwon } from '../../shared/money.ts';
import { PAYMENT_KINDS, type Payment, type PaymentKind, type Quote } from '../../shared/budget.ts';
import { kstDate } from '../../shared/time.ts';
import { endpoints } from '@/ui/api';
import { buttonClass, ErrorText, inputClass } from '@/ui/pages/parts';
import { manwonText, PAYMENT_KIND_LABEL, toPaidBody, toPaymentBody } from '@/ui/view/quoteText';
import type { QuoteRecords } from './useQuoteRecords';

type Open = { kind: 'paid'; paymentId: string } | { kind: 'delete'; paymentId: string } | { kind: 'add' } | null;

const smallButton = 'inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg px-3 text-sm font-medium ring-1 disabled:opacity-50';

export default function PaymentRows({ quote, records, disabled }: { quote: Quote; records: QuoteRecords; disabled: boolean }) {
  const [openState, setOpen] = useState<Open>(null);
  // 다시 불러온 뒤 그 줄이 없어졌으면 열린 입력도 없는 것으로 본다
  const open = openState && 'paymentId' in openState && !quote.payments.some((p) => p.id === openState.paymentId) ? null : openState;
  const [formError, setFormError] = useState<string | null>(null);

  const send = async (fn: () => Promise<unknown>) => {
    const r = await records.change(fn);
    if (r.outcome === 'invalid') setFormError(r.errors.form ?? Object.values(r.errors)[0] ?? null);
    // 저장 실패·거절이면 입력을 그대로 두어 다시 보낼 수 있게 한다(오류는 목록 위에 보인다)
    else if (r.outcome === 'saved' || r.outcome === 'conflict' || r.outcome === 'not_found') setOpen(null);
  };
  const show = (o: Open) => {
    setFormError(null);
    setOpen(o);
  };

  return (
    <section className="space-y-2" aria-label="지급 일정">
      <h3 className="text-xs font-semibold text-stone-500">지급 일정</h3>
      {quote.payments.length === 0 && <p className="text-sm text-stone-500">아직 지급 줄이 없습니다</p>}
      <ul className="divide-y divide-stone-100">
        {quote.payments.map((p) => (
          <li key={p.id} className="space-y-2 py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="font-medium">{PAYMENT_KIND_LABEL[p.kind]}</span>
              <span className="text-sm">
                예정 {formatManwon(p.plannedKrw)} · {p.plannedDate ?? '날짜 없음'}
              </span>
            </div>
            {p.paidKrw !== null ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-teal-800">
                  보냄 {formatManwon(p.paidKrw)} · {p.paidDate ?? '날짜 없음'}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => void send(() => endpoints.changePayment(p.id, { paidKrw: null, paidDate: null }))}
                  className={clsx(smallButton, 'bg-white text-stone-700 ring-stone-300')}
                >
                  되돌리기
                </button>
              </div>
            ) : open?.kind === 'paid' && open.paymentId === p.id ? (
              <PaidRow payment={p} busy={records.busy} error={formError} onSave={(body) => void send(() => endpoints.changePayment(p.id, body))} onCancel={() => show(null)} onError={setFormError} />
            ) : open?.kind === 'delete' && open.paymentId === p.id ? null : (
              <div className="flex gap-2">
                <button type="button" disabled={disabled || open !== null} onClick={() => show({ kind: 'paid', paymentId: p.id })} className={buttonClass('primary')}>
                  보냈어요
                </button>
                <button
                  type="button"
                  disabled={disabled || open !== null}
                  onClick={() => show({ kind: 'delete', paymentId: p.id })}
                  className={clsx(smallButton, 'bg-white text-stone-500 ring-stone-200')}
                >
                  줄 지우기
                </button>
              </div>
            )}
            {open?.kind === 'delete' && open.paymentId === p.id && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-red-50 p-2">
                <span className="text-sm text-red-800">이 지급 줄을 지울까요?</span>
                <button type="button" disabled={records.busy} onClick={() => void send(() => endpoints.deletePayment(p.id))} className={buttonClass('danger')}>
                  지우기
                </button>
                <button type="button" onClick={() => show(null)} className={buttonClass('secondary')}>
                  취소
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {open?.kind === 'add' ? (
        <AddRow busy={records.busy} error={formError} onError={setFormError} onSave={(body) => void send(() => endpoints.addPayment(quote.id, body))} onCancel={() => show(null)} />
      ) : (
        <button type="button" disabled={disabled || open !== null} onClick={() => show({ kind: 'add' })} className={buttonClass('secondary')}>
          지급 줄 추가
        </button>
      )}
    </section>
  );
}

function PaidRow({
  payment: p,
  busy,
  error,
  onSave,
  onCancel,
  onError,
}: {
  payment: Payment;
  busy: boolean;
  error: string | null;
  onSave: (body: { paidKrw: number; paidDate: string }) => void;
  onCancel: () => void;
  onError: (e: string | null) => void;
}) {
  const [manwon, setManwon] = useState(() => manwonText(p.plannedKrw));
  const [date, setDate] = useState(() => kstDate(Date.now()));
  const save = () => {
    const r = toPaidBody({ manwon, date });
    if (!r.ok) return onError(Object.values(r.errors).join(' · '));
    onError(null);
    onSave(r.body);
  };
  return (
    <div className="space-y-2 rounded-lg bg-teal-50 p-3 ring-1 ring-teal-200">
      <div className="flex gap-2">
        <label className="min-w-0 flex-1 space-y-1">
          <span className="block text-xs text-stone-600">보낸 금액 (만 원)</span>
          <input inputMode="decimal" value={manwon} onChange={(e) => setManwon(e.target.value)} className={inputClass} />
        </label>
        <label className="min-w-0 flex-1 space-y-1">
          <span className="block text-xs text-stone-600">보낸 날</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        </label>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={save} className={buttonClass('primary')}>
          저장
        </button>
        <button type="button" onClick={onCancel} className={buttonClass('secondary')}>
          취소
        </button>
      </div>
    </div>
  );
}

function AddRow({
  busy,
  error,
  onSave,
  onCancel,
  onError,
}: {
  busy: boolean;
  error: string | null;
  onSave: (body: { kind: PaymentKind; plannedKrw: number; plannedDate: string | null }) => void;
  onCancel: () => void;
  onError: (e: string | null) => void;
}) {
  const [kind, setKind] = useState<PaymentKind>('deposit');
  const [plannedManwon, setPlannedManwon] = useState('');
  const [plannedDate, setPlannedDate] = useState('');
  const save = () => {
    const r = toPaymentBody({ kind, plannedManwon, plannedDate });
    if (!r.ok) return onError(Object.values(r.errors).join(' · '));
    onError(null);
    onSave(r.body);
  };
  return (
    <div className="space-y-2 rounded-lg bg-stone-50 p-3 ring-1 ring-stone-200">
      <label className="block space-y-1">
        <span className="block text-xs text-stone-600">종류</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as PaymentKind)} className={inputClass}>
          {PAYMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {PAYMENT_KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <div className="flex gap-2">
        <label className="min-w-0 flex-1 space-y-1">
          <span className="block text-xs text-stone-600">예정 금액 (만 원)</span>
          <input inputMode="decimal" value={plannedManwon} onChange={(e) => setPlannedManwon(e.target.value)} className={inputClass} />
        </label>
        <label className="min-w-0 flex-1 space-y-1">
          <span className="block text-xs text-stone-600">예정일 (선택)</span>
          <input type="date" value={plannedDate} onChange={(e) => setPlannedDate(e.target.value)} className={inputClass} />
        </label>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={save} className={buttonClass('primary')}>
          추가
        </button>
        <button type="button" onClick={onCancel} className={buttonClass('secondary')}>
          취소
        </button>
      </div>
    </div>
  );
}
