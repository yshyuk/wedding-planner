// 한 단계의 "우리 기록"(견적·계약·지급)과 그 단계의 예산 숫자. Stage 화면이 하나 만들어 기록 목록과 후보 카드에 나눠 준다.
// 변경은 한 번에 하나(inFlight). 변경 뒤에는 기록과 예산을 함께 다시 불러오고, 실패하면 stale 로 두어
// 그 숫자들을 "다시 불러와야 합니다"로 바꾼다(afterQuoteChange).
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Quote, StageBudget } from '../../shared/budget.ts';
import type { StageKey } from '../../shared/stages.ts';
import { ApiError, apiErrorCode, endpoints } from '@/ui/api';
import { afterQuoteChange, fieldErrorsFrom, quoteOutcomeOf, type FieldErrors, type QuoteOutcome } from '@/ui/view/quoteText';

// 열려 있는 기록 입력(한 번에 하나). 후보 카드에서 열면 candidate 가 붙는다.
export type Editing = { kind: 'new'; candidate: { id: string; name: string } | null } | { kind: 'edit'; quoteId: string };

export type ChangeResult = { outcome: QuoteOutcome } | { outcome: 'invalid'; errors: FieldErrors } | { outcome: 'busy' };

export type QuoteRecords = {
  stageKey: StageKey;
  quotes: Quote[] | null; // 처음 불러오기 전 null
  budget: StageBudget | null;
  loadFailed: boolean; // 처음 불러오기 실패
  stale: string | null; // 있으면 기록·예산 숫자를 숨긴다
  busy: boolean;
  error: string | null;
  notice: string | null;
  editing: Editing | null;
  setEditing: Dispatch<SetStateAction<Editing | null>>;
  change: (send: () => Promise<unknown>) => Promise<ChangeResult>;
  reload: () => Promise<boolean>; // 변경 없이 다시 불러오기(실패하면 stale)
};

function invalidIssues(e: unknown): unknown {
  return e instanceof ApiError && e.status === 400 && apiErrorCode(e) === 'invalid_request' ? (e.body as { issues?: unknown }).issues : undefined;
}

export function useQuoteRecords(stageKey: StageKey): QuoteRecords {
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [budget, setBudget] = useState<StageBudget | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [stale, setStale] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const inFlight = useRef(false);
  const seq = useRef(0); // 마지막으로 보낸 불러오기만 반영한다

  // 성공하면 true. 실패하면 지금 보이는 것을 그대로 두고 false.
  const refresh = useCallback(async (): Promise<boolean> => {
    const mine = ++seq.current;
    try {
      const [q, b] = await Promise.all([endpoints.stageQuotes(stageKey), endpoints.budget()]);
      if (mine !== seq.current) return true;
      setQuotes(q.quotes);
      setBudget(b.stages.find((s) => s.key === stageKey) ?? null);
      setStale(null);
      setLoadFailed(false);
      // 고치던 기록이 그 사이 없어졌으면 입력을 닫는다
      setEditing((e) => (e?.kind === 'edit' && !q.quotes.some((x) => x.id === e.quoteId) ? null : e));
      return true;
    } catch {
      return false;
    }
  }, [stageKey]);

  useEffect(() => {
    void refresh().then((ok) => {
      if (!ok) setLoadFailed(true);
    });
  }, [refresh]);

  const change = useCallback(
    async (send: () => Promise<unknown>): Promise<ChangeResult> => {
      if (inFlight.current) return { outcome: 'busy' };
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
          const issues = invalidIssues(e);
          // 400 은 서버가 아무것도 바꾸지 않았다. 입력을 열어 둔 채 칸별 오류를 보여 준다.
          if (issues !== undefined) return { outcome: 'invalid', errors: fieldErrorsFrom(issues) };
          outcome = quoteOutcomeOf(e instanceof ApiError ? e.status : null, apiErrorCode(e));
        }
        // 저장됐거나 그 사이 바뀌었으면 입력은 옛 값 위에 있으므로 닫는다
        if (outcome === 'saved' || outcome === 'conflict' || outcome === 'not_found') setEditing(null);
        const r = afterQuoteChange(outcome, await refresh());
        setError(r.error);
        if (r.stale) {
          setStale(r.notice);
          setEditing(null);
        } else {
          setNotice(r.notice);
        }
        return { outcome };
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [refresh],
  );

  const reload = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    try {
      const ok = await refresh();
      if (!ok) {
        setStale('새로 불러오지 못했습니다');
        setEditing(null);
      }
      return ok;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [refresh]);

  return { stageKey, quotes, budget, loadFailed, stale, busy, error, notice, editing, setEditing, change, reload };
}
