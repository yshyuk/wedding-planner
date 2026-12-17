// 단계 화면 아래 "우리 기록": 이 단계의 예산 다섯 숫자, 업체별 기록 카드, [기록 추가], 둘 이상이면 [나란히 보기].
// 업체·사용자가 쓴 글은 React 텍스트로만 그린다. 예산 숫자는 GET /api/budget 의 값을 글로만 바꾼다.
// 변경 뒤 다시 불러오지 못하면(stale) 기록과 예산 숫자를 "다시 불러와야 합니다"로 바꾸고 [다시 불러오기]를 보여 준다.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { clsx } from 'clsx';
import { formatManwon } from '../../shared/money.ts';
import type { Quote } from '../../shared/budget.ts';
import { endpoints } from '@/ui/api';
import { buttonClass, EditedBy, ErrorText, LoadFailed, Loading, Section } from '@/ui/pages/parts';
import { compareMatrix, LINKED_REFUSAL, QUOTE_STATUS_LABEL, quoteTotalText } from '@/ui/view/quoteText';
import BudgetFigures, { BUDGET_STALE_TEXT } from './BudgetFigures';
import PaymentRows from './PaymentRows';
import QuoteForm from './QuoteForm';
import type { QuoteRecords } from './useQuoteRecords';

export function StaleNotice({ text, busy, onReload }: { text: string; busy: boolean; onReload: () => void }) {
  return (
    <div role="alert" className="space-y-2 rounded-lg bg-amber-50 px-3 py-2 ring-1 ring-amber-200">
      <p className="text-sm text-amber-900">{text}</p>
      <button type="button" disabled={busy} onClick={onReload} className={buttonClass('secondary')}>
        다시 불러오기
      </button>
    </div>
  );
}

export default function QuoteList({ records }: { records: QuoteRecords }) {
  const [comparing, setComparing] = useState(false);
  const { quotes, stale, editing, busy } = records;
  const locked = busy || stale !== null || editing !== null; // 다른 입력이 열려 있거나 요청 중

  const addButton = (
    <button type="button" disabled={locked || quotes === null} onClick={() => records.setEditing({ kind: 'new', candidate: null })} className={buttonClass('secondary')}>
      기록 추가
    </button>
  );

  if (quotes === null) {
    return (
      <Section title="우리 기록" action={addButton}>
        {records.loadFailed ? <LoadFailed onRetry={() => void records.reload()} /> : <Loading />}
      </Section>
    );
  }

  return (
    <Section title="우리 기록" action={addButton}>
      <div className="space-y-2 rounded-xl bg-white p-4 ring-1 ring-stone-200">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold text-stone-500">이 단계 예산</h3>
          <Link to="/budget" className="text-xs text-teal-800 underline">
            예산 화면
          </Link>
        </div>
        {stale ? (
          <p className="text-sm text-stone-500">{BUDGET_STALE_TEXT}</p>
        ) : records.budget ? (
          <BudgetFigures row={records.budget} />
        ) : (
          <p className="text-sm text-stone-500">예산을 불러오지 못했습니다</p>
        )}
      </div>

      {stale && <StaleNotice text={stale} busy={busy} onReload={() => void records.reload()} />}
      {records.notice && (
        <p role="status" className="text-sm text-amber-800">
          {records.notice}
        </p>
      )}
      {/* 지울 수 없는 기록 안내는 그 기록 카드에 보인다(목록 위는 화면 밖일 수 있다) */}
      {records.error && editing === null && records.error !== LINKED_REFUSAL && <ErrorText>{records.error}</ErrorText>}

      {editing?.kind === 'new' && editing.candidate === null && <QuoteForm key="new" records={records} target={{ kind: 'new', candidate: null }} />}

      {stale ? (
        <p className="text-sm text-stone-500">{BUDGET_STALE_TEXT}</p>
      ) : quotes.length === 0 ? (
        editing === null && <p className="text-sm text-stone-500">아직 기록이 없습니다. 상담하거나 견적을 받으면 [기록 추가]로 남겨 두세요.</p>
      ) : (
        <>
          {quotes.length >= 2 && (
            <button type="button" aria-pressed={comparing} onClick={() => setComparing(!comparing)} className={buttonClass('secondary')}>
              {comparing ? '나란히 보기 닫기' : '나란히 보기'}
            </button>
          )}
          {comparing && quotes.length >= 2 && <CompareTable quotes={quotes} />}
          <ul className="space-y-3">
            {quotes.map((q) =>
              editing?.kind === 'edit' && editing.quoteId === q.id ? (
                <li key={q.id}>
                  <QuoteForm records={records} target={{ kind: 'edit', quote: q }} />
                </li>
              ) : (
                <QuoteCard key={q.id} quote={q} records={records} locked={locked} />
              ),
            )}
          </ul>
        </>
      )}
    </Section>
  );
}

function QuoteCard({ quote: q, records, locked }: { quote: Quote; records: QuoteRecords; locked: boolean }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [refused, setRefused] = useState(false); // 이 카드에서 지우려다 거절됨
  const confirmRef = useRef<HTMLDivElement>(null);
  const refusalRef = useRef<HTMLParagraphElement>(null);
  // 다른 변경이 시작되면 이 카드의 거절 안내는 지난 일이다
  useEffect(() => {
    if (records.busy) setRefused(false);
  }, [records.busy]);
  // 줄 안 확인이 열리면(또는 거절 안내가 뜨면) 아래 탭 막대에 가리지 않게 화면 안으로 옮긴다
  useEffect(() => {
    if (confirmDelete) confirmRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [confirmDelete]);
  const showRefusal = refused && records.error === LINKED_REFUSAL;
  useEffect(() => {
    if (showRefusal) refusalRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [showRefusal]);
  const total = quoteTotalText(q);
  const texts = (
    [
      ['좋았던 점', q.liked],
      ['아쉬웠던 점', q.disliked],
      ['메모', q.memo],
    ] as const
  ).filter(([, v]) => v.trim() !== '');

  const remove = async () => {
    const r = await records.change(() => endpoints.deleteQuote(q.id));
    if (r.outcome !== 'busy') setConfirmDelete(false);
    if (r.outcome === 'linked_to_confirmation') setRefused(true);
  };

  return (
    <li className="space-y-3 rounded-xl bg-white p-4 text-sm ring-1 ring-stone-200">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="font-semibold break-words">{q.vendorName}</p>
          <p className="text-xs text-stone-500">
            상담 {q.consultedAt ?? '날짜 없음'}
            {q.candidateId !== null && ' · 조사 후보'}
          </p>
        </div>
        <span
          className={clsx(
            'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
            q.status === 'contracted' ? 'bg-teal-700 text-white' : q.status === 'rejected' ? 'bg-stone-100 text-stone-500' : 'bg-teal-50 text-teal-800 ring-1 ring-teal-200',
          )}
        >
          {QUOTE_STATUS_LABEL[q.status]}
        </span>
      </div>

      {total ? (
        <p>
          <span className="font-medium">{total.text}</span>
          {total.note && <span className="ml-1 text-xs text-amber-800">({total.note})</span>}
        </p>
      ) : (
        <p className="text-stone-500">견적 금액 없음</p>
      )}
      {q.items.length > 0 && (
        <ul className="space-y-0.5 text-stone-700">
          {q.items.map((it, i) => (
            <li key={i} className="flex justify-between gap-2">
              <span className="min-w-0 break-words">{it.label}</span>
              <span className="shrink-0">{formatManwon(it.amountKrw)}</span>
            </li>
          ))}
        </ul>
      )}

      {q.status === 'contracted' && q.contractAmountKrw !== null && (
        <p className="rounded-lg bg-teal-50 px-3 py-2 text-teal-900">
          계약 {q.contractDate ?? '날짜 없음'} · {formatManwon(q.contractAmountKrw)}
        </p>
      )}

      {texts.map(([label, v]) => (
        <div key={label}>
          <p className="text-xs font-semibold text-stone-500">{label}</p>
          <p className="break-words whitespace-pre-line text-stone-700">{v}</p>
        </div>
      ))}

      {q.status === 'contracted' && <PaymentRows quote={q} records={records} disabled={locked} />}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <EditedBy by={q.updatedBy} at={q.updatedAt} />
        {!confirmDelete && (
          <div className="flex gap-2">
            <button type="button" disabled={locked} onClick={() => records.setEditing({ kind: 'edit', quoteId: q.id })} className={buttonClass('secondary')}>
              고치기
            </button>
            <button type="button" disabled={locked} onClick={() => setConfirmDelete(true)} className={buttonClass('danger')}>
              지우기
            </button>
          </div>
        )}
      </div>
      {showRefusal && (
        <p ref={refusalRef} role="alert" className="scroll-mb-24 text-red-700">
          {LINKED_REFUSAL}
        </p>
      )}
      {confirmDelete && (
        <div ref={confirmRef} className="scroll-mb-24 space-y-2 rounded-lg bg-red-50 p-3">
          <p className="text-red-800">이 기록을 지울까요? 지급 줄도 함께 지워집니다.</p>
          <div className="flex gap-2">
            <button type="button" disabled={records.busy} onClick={() => void remove()} className={buttonClass('danger')}>
              지우기
            </button>
            <button type="button" onClick={() => setConfirmDelete(false)} className={buttonClass('secondary')}>
              취소
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

// 업체를 열, 항목 이름을 행으로. 이 표만 가로로 스크롤한다(화면 전체는 스크롤하지 않는다).
function CompareTable({ quotes }: { quotes: Quote[] }) {
  const m = compareMatrix(quotes);
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <table className="min-w-full border-separate border-spacing-0 text-sm">
        <caption className="sr-only">업체별 견적 나란히 보기</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 bg-stone-50 px-2 py-2 text-left text-xs font-semibold text-stone-500">
              항목
            </th>
            {m.vendors.map((v) => (
              <th key={v.id} scope="col" className="min-w-28 px-2 py-2 text-left font-semibold break-words">
                {v.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {m.rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className="sticky left-0 max-w-32 bg-stone-50 px-2 py-1.5 text-left font-normal break-words text-stone-700">
                {r.label}
              </th>
              {r.cells.map((c, i) => (
                <td key={i} className={clsx('px-2 py-1.5', c === '—' && 'text-stone-400')}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <th scope="row" className="sticky left-0 border-t border-stone-200 bg-stone-50 px-2 py-2 text-left font-semibold">
              합계
            </th>
            {m.totals.map((t, i) => (
              <td key={i} className="border-t border-stone-200 px-2 py-2 font-medium break-words">
                {t}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
