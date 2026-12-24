// 예산 화면(설계서 §6.4, §13 예시 3). 단계마다 배분 · 계약 · 가용 · 지급 · 미지급과 합계.
// 숫자는 모두 GET /api/budget 이 계산한 값이고, 화면은 글로 바꾸기(budgetCells)와 두 숫자 비교(allocationOverNote)만 한다.
// 배분은 눌러서 고친다(PATCH /api/stages/:key). 변경 뒤에는 다시 불러오고, 실패하면 숫자를 "다시 불러와야 합니다"로 바꾼다.
import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router';
import { clsx } from 'clsx';
import { formatManwon } from '../../shared/money.ts';
import type { StageKey, StageView } from '../../shared/stages.ts';
import { ApiError, apiErrorCode, endpoints } from '@/ui/api';
import BudgetFigures, { BUDGET_STALE_TEXT } from '@/ui/quotes/BudgetFigures';
import { StaleNotice } from '@/ui/quotes/QuoteList';
import { useLoad } from '@/ui/useLoad';
import { afterQuoteChange, allocationOverNote, canFillByRatio, manwonText, okKrw, parseManwon, quoteOutcomeOf, type QuoteOutcome } from '@/ui/view/quoteText';
import type { BudgetView } from '@/ui/view/quoteTypes';
import { buttonClass, EditedBy, ErrorText, inputClass, LoadFailed, Loading } from './parts';

type Data = { budget: BudgetView; stages: StageView[] };

const loadAll = async (): Promise<Data> => {
  const [budget, stages] = await Promise.all([endpoints.budget(), endpoints.stages()]);
  return { budget, stages };
};

export default function Budget() {
  const { data, setData, failed, reload } = useLoad(loadAll);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stale, setStale] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<StageKey | null>(null);
  const [confirmFill, setConfirmFill] = useState(false);
  const inFlight = useRef(false);

  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      setData(await loadAll());
      setStale(null);
      return true;
    } catch {
      return false;
    }
  }, [setData]);

  // 변경은 한 번에 하나. 저장 결과와 다시 불러오기 결과로 알림과 "숫자 숨김"을 정한다.
  const change = async (send: () => Promise<unknown>): Promise<QuoteOutcome | 'busy'> => {
    if (inFlight.current) return 'busy';
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let outcome: QuoteOutcome;
      try {
        await send();
        outcome = 'saved';
      } catch (e) {
        outcome = quoteOutcomeOf(e instanceof ApiError ? e.status : null, apiErrorCode(e));
      }
      const r = afterQuoteChange(outcome, await refresh());
      setError(r.error);
      if (r.stale) setStale(r.notice);
      else setNotice(r.notice);
      return outcome;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const retry = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      if (!(await refresh())) setStale('새로 불러오지 못했습니다');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (failed) return <LoadFailed onRetry={reload} />;
  if (!data) return <Loading />;

  const { budget } = data;
  const overNote = allocationOverNote(budget.totalBudgetKrw, budget.total.allocatedKrw);
  const showFill = canFillByRatio(budget.totalBudgetKrw, budget.stages);
  const locked = busy || stale !== null;
  const editorOf = new Map(data.stages.map((s) => [s.key, s]));

  return (
    <div className="planner-entry space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">결혼 예산</h1>

      <section className="space-y-4 rounded-2xl bg-white p-5 ring-1 ring-stone-200">
        <p className="text-sm">
          전체 예산{' '}
          {stale ? (
            <span className="text-stone-500">{BUDGET_STALE_TEXT}</span>
          ) : budget.totalBudgetKrw === null ? (
            <>
              <span className="text-stone-500">없음</span> ·{' '}
              <Link to="/settings" className="text-teal-800 underline">
                설정에서 넣기
              </Link>
            </>
          ) : (
            <span className="ml-2 text-xl font-semibold text-teal-900">{formatManwon(budget.totalBudgetKrw)}</span>
          )}
        </p>
        {!stale && (
          <>
            {budget.totalBudgetKrw !== null && budget.totalBudgetKrw > 0 && budget.total.allocatedKrw !== null && (
              <div>
                <p className="mb-2 text-sm text-stone-600">전체 예산 중 {formatManwon(budget.total.allocatedKrw)} 배분</p>
                <div className="meter budget-meter" aria-hidden>
                  <div className={overNote ? 'excess' : ''} style={{ width: `${Math.min(100, 100 * budget.total.allocatedKrw / budget.totalBudgetKrw)}%` }} />
                </div>
              </div>
            )}
            <BudgetFigures row={budget.total} />
          </>
        )}
        {!stale && overNote && <p className="text-sm text-red-700">{overNote}</p>}
        {!stale && showFill && !confirmFill && (
          <button type="button" disabled={locked} onClick={() => setConfirmFill(true)} className={buttonClass('secondary')}>
            비율로 채우기
          </button>
        )}
        {!stale && showFill && confirmFill && (
          <div className="space-y-2 rounded-lg bg-amber-50 p-3 ring-1 ring-amber-200">
            <p className="text-sm text-amber-900">배분이 빈 단계만 전체 예산의 정해 둔 비율로 채웁니다. 이미 넣은 배분은 바꾸지 않습니다.</p>
            <p className="text-xs text-amber-900">근거 없는 임시 비율입니다. 채운 뒤 고쳐 쓰세요</p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void change(endpoints.suggestBudget).then((o) => o !== 'busy' && setConfirmFill(false))}
                className={buttonClass('primary')}
              >
                채우기
              </button>
              <button type="button" onClick={() => setConfirmFill(false)} className={buttonClass('secondary')}>
                취소
              </button>
            </div>
          </div>
        )}
      </section>

      {stale && <StaleNotice text={stale} busy={busy} onReload={() => void retry()} />}
      {notice && (
        <p role="status" className="text-sm text-amber-800">
          {notice}
        </p>
      )}
      {error && <ErrorText>{error}</ErrorText>}

      <ul className="grid gap-3 lg:grid-cols-2 lg:items-start">
        {budget.stages.map((row) => {
          const editor = editorOf.get(row.key);
          return (
            <li key={row.key} className="space-y-3 rounded-xl bg-white p-4 ring-1 ring-stone-200">
              <div className="flex items-baseline justify-between gap-2">
                <Link to={`/stage/${row.key}`} className="font-semibold text-stone-900 underline-offset-2 hover:underline">
                  {row.label}
                </Link>
                {editor && <EditedBy by={editor.updatedBy} at={editor.updatedAt} />}
              </div>
              {stale ? (
                <p className="text-sm text-stone-500">{BUDGET_STALE_TEXT}</p>
              ) : editingKey === row.key ? (
                <AllocationEditor
                  label={row.label}
                  initialKrw={row.allocatedKrw}
                  busy={busy}
                  onSave={async (krw) => {
                    const o = await change(() => endpoints.setStageBudget(row.key, krw));
                    if (o !== 'busy' && o !== 'failed') setEditingKey(null);
                  }}
                  onCancel={() => setEditingKey(null)}
                />
              ) : (
                <BudgetFigures
                  row={row}
                  allocatedSlot={
                    <button
                      type="button"
                      disabled={locked || editingKey !== null}
                      onClick={() => setEditingKey(row.key)}
                      aria-label={`${row.label} 배분 고치기`}
                      className={clsx('-my-1 min-h-9 text-left underline decoration-dotted underline-offset-4 disabled:no-underline', row.allocatedKrw === null && 'text-stone-500')}
                    >
                      {row.allocatedKrw === null ? '넣기' : formatManwon(row.allocatedKrw)}
                    </button>
                  }
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function AllocationEditor({
  label,
  initialKrw,
  busy,
  onSave,
  onCancel,
}: {
  label: string;
  initialKrw: number | null;
  busy: boolean;
  onSave: (krw: number | null) => Promise<void>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(() => manwonText(initialKrw));
  const [error, setError] = useState<string | null>(null);
  const parsed = parseManwon(value);
  const id = `allocation-${label}`;
  const save = () => {
    if (parsed !== null && !okKrw(parsed)) {
      setError('0 이상 1,000억 이하의 숫자(만 원)로 넣어 주세요');
      return;
    }
    setError(null);
    void onSave(parsed);
  };
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium text-stone-700">
        배분 (만 원)
      </label>
      <input id={id} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className={inputClass} />
      <p className="text-xs text-stone-500">{parsed === null ? '비우면 배분을 지웁니다' : Number.isNaN(parsed) ? '' : formatManwon(parsed)}</p>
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
