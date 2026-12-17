// 예식장 단계의 조사 영역: 요청, 상태, 평균 비교 칸, 후보 목록. 설계서 §6.3.
// 진행 중(대기·조사 중)일 때만 20초마다 다시 불러오고, 화면이 가려지거나 떠나면 멈춘다.
// 확인 블록이 열려 있거나 변경 요청이 오가는 동안에는 polling 결과를 반영하지 않는다(손가락 아래 항목이 바뀌지 않게).
// 변경이 저장된 뒤 다시 불러오지 못하면 총액을 숨기고 [다시 불러오기]를 보여 준다(afterChange).
// 후보 카드의 [기록 추가]·기록 요약과 확인 표시에 연결할 상담 기록은 Stage 가 가진 우리 기록(records)을 쓴다.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EffectiveItem } from '../../shared/research/marks.ts';
import type { OptionCode } from '../../shared/research/options.ts';
import { apiErrorCode, ApiError, endpoints } from '@/ui/api';
import { buttonClass, ErrorText, LoadFailed, Loading, SAVE_FAILED, Section } from '@/ui/pages/parts';
import QuoteForm from '@/ui/quotes/QuoteForm';
import type { QuoteRecords } from '@/ui/quotes/useQuoteRecords';
import { useLoad } from '@/ui/useLoad';
import { confirmQuoteId } from '@/ui/view/quoteText';
import { afterChange, draftStillValid, listHeaderText, shouldPoll, type ChangeOutcome, type ConfirmDraft } from '@/ui/view/researchText';
import type { CandidateView, MissingCondition, VenueResearchView } from '@/ui/view/researchTypes';
import CandidateCard, { ExcludedRow, LinkOrText, STALE_TEXT, type CardActions } from './CandidateCard';
import RequestForm from './RequestForm';
import StatsBox from './StatsBox';

const POLL_MS = 20_000;
const DRAFT_CLOSED = '결과가 바뀌어 닫았습니다';

// active 인 동안 visible 일 때만 interval 로 tick 을 부른다. 다시 보이면 곧바로 한 번 부르고 이어 간다.
function usePolling(active: boolean, tick: () => void) {
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      if (timer === undefined) timer = setInterval(tick, POLL_MS);
    };
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        tick();
        start();
      } else {
        stop();
      }
    };
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, tick]);
}

export default function VenueResearch({ budgetKrw, records }: { budgetKrw: number | null; records: QuoteRecords }) {
  const { data, setData, failed, reload } = useLoad(endpoints.venueResearch);
  const wedding = useLoad(endpoints.wedding);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [staleNotice, setStaleNotice] = useState<string | null>(null); // 있으면 총액을 숨긴다
  const [serverMissing, setServerMissing] = useState<MissingCondition[]>([]);
  const [draft, setDraftState] = useState<ConfirmDraft | null>(null);
  const [draftNote, setDraftNote] = useState('');
  // 블록이 다른 이유로 닫혔다는 안내. 다른 알림과 따로 두어, 같은 동작의 결과 알림(null 포함)이 지우지 않게 한다.
  const [draftNotice, setDraftNotice] = useState<string | null>(null);

  const seq = useRef(0); // 마지막으로 보낸 불러오기만 반영한다
  const inFlight = useRef(false); // 변경 요청은 한 번에 하나(두 번 눌러도 한 번만)
  const pollInFlight = useRef(false);
  const missedPoll = useRef(false); // 멈춘 동안 polling 결과를 버렸거나 tick 을 건너뛰었음
  const pollRef = useRef<() => void>(() => {});
  // 규칙: draft 가 있다 ⇔ 그 확인 블록이 화면에 그려져 있다. 블록이 사라지는 모든 경로(취소, 확인 보냄, 카드 접기·사라짐,
  // 제외, 결과 바뀜)는 closeDraft 로 닫는다.
  const draftRef = useRef<ConfirmDraft | null>(null);
  const paused = () => inFlight.current || draftRef.current !== null;

  // 멈춤이 풀렸고 그동안 놓친 polling 이 있으면 곧바로 한 번 부른다
  const resumePolling = useCallback(() => {
    if (paused() || !missedPoll.current) return;
    pollRef.current();
  }, []);

  const openDraft = (d: ConfirmDraft) => {
    draftRef.current = d;
    setDraftState(d);
  };
  const closeDraft = useCallback(
    (notice: string | null = null) => {
      if (draftRef.current === null) return;
      draftRef.current = null;
      setDraftState(null);
      if (notice) setDraftNotice(notice);
      resumePolling();
    },
    [resumePolling],
  );

  // 성공하면 true. 실패하면 지금 보이는 것을 그대로 두고 false.
  const refresh = useCallback(
    async (source: 'poll' | 'action'): Promise<boolean> => {
      const mine = ++seq.current;
      try {
        const next = await endpoints.venueResearch();
        if (source === 'poll' && paused()) {
          missedPoll.current = true; // 확인 중이거나 변경 중이면 polling 결과는 버린다
          return true;
        }
        if (mine !== seq.current) return true;
        missedPoll.current = false;
        setData(next);
        setStaleNotice(null);
        const d = draftRef.current;
        if (d && !draftStillValid(d, next.candidates)) closeDraft(DRAFT_CLOSED);
        return true;
      } catch {
        return false;
      }
    },
    [setData, closeDraft],
  );

  const poll = useCallback(() => {
    if (paused()) {
      missedPoll.current = true;
      return;
    }
    if (pollInFlight.current) return;
    pollInFlight.current = true;
    void refresh('poll').finally(() => {
      pollInFlight.current = false;
    });
  }, [refresh]);
  pollRef.current = poll;

  usePolling(data?.request ? shouldPoll(data.request.status) : false, poll);

  if (failed) return <LoadFailed onRetry={reload} />;
  if (!data) return <Loading />;

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    setDraftNotice(null);
    try {
      await action();
    } finally {
      inFlight.current = false;
      setBusy(false);
      resumePolling();
    }
  }

  // 후보·표시 변경. 저장 결과와 다시 불러오기 결과로 알림과 "총액 숨김"을 정한다.
  const change = (send: () => Promise<unknown>) =>
    run(async () => {
      let outcome: ChangeOutcome;
      try {
        await send();
        outcome = 'saved';
      } catch (e) {
        const code = apiErrorCode(e);
        outcome = code === 'amount_changed' ? 'amount_changed' : code === 'unknown_quote' ? 'unknown_quote' : 'failed';
      }
      // 연결하려던 상담 기록이 없으면 기록 목록도 새로 불러온다
      if (outcome === 'unknown_quote') void records.reload();
      const r = afterChange(outcome, await refresh('action'));
      setError(r.error);
      if (r.stale) {
        setStaleNotice(r.notice);
        closeDraft(); // 카드 본문이 가려지므로 열린 블록도 닫는다
      } else {
        setNotice(r.notice);
      }
    });

  const request = async (options: OptionCode[], memo: string) => {
    let ok = false;
    await run(async () => {
      try {
        await endpoints.requestVenueResearch(options, memo);
        setServerMissing([]);
        ok = true;
      } catch (e) {
        const code = apiErrorCode(e);
        if (code === 'wedding_info_missing' && e instanceof ApiError) {
          setServerMissing((e.body as { missing?: MissingCondition[] }).missing ?? []);
        } else if (code === 'active_request_exists') {
          setNotice('이미 진행 중인 조사가 있습니다');
        } else {
          setError(SAVE_FAILED);
        }
      }
      await refresh('action');
    });
    return ok;
  };

  const retry = (requestId: string) =>
    run(async () => {
      try {
        await endpoints.retryResearch(requestId);
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) setNotice('아직 진행 중인 조사가 있습니다');
        else setError(SAVE_FAILED);
      }
      await refresh('action');
    });

  const actions: CardActions = {
    disabled: busy || staleNotice !== null,
    stale: staleNotice !== null,
    draft,
    draftNote,
    onDraftNote: setDraftNote,
    onOpenConfirm: (c: CandidateView, it: EffectiveItem) => {
      if (inFlight.current || staleNotice !== null) return;
      setNotice(null);
      setDraftNotice(null);
      setDraftNote('');
      // 연결할 상담 기록은 아직 고르지 않은 상태로 연다. 기본값(그 후보의 가장 최근 기록)은 confirmQuoteId 가 지금 목록으로 정한다.
      openDraft({ candidateId: c.id, itemKey: it.key, amountKrw: it.amountKrw, amountMaxKrw: it.amountMaxKrw, resultId: c.lastResultId, quoteId: null, quoteChosen: false });
    },
    onDraftQuote: (quoteId) => {
      const d = draftRef.current;
      if (d && !inFlight.current) openDraft({ ...d, quoteId, quoteChosen: true });
    },
    onCloseConfirm: () => closeDraft(),
    onSubmitConfirm: () => {
      const d = draftRef.current;
      if (!d || inFlight.current) return;
      const note = draftNote;
      // 기록 목록이 낡았거나 없으면 옛 기록을 보내지 않는다(null)
      const quoteId = confirmQuoteId(d, records.quotes, records.stale !== null);
      // 보낼 값은 d 에 있다. change 가 먼저 inFlight 를 세워(동기) polling 을 멈춘 뒤 블록을 닫는다.
      const sent = change(() =>
        endpoints.markPrice(d.candidateId, {
          itemKey: d.itemKey,
          amountKrw: d.amountKrw,
          amountMaxKrw: d.amountMaxKrw,
          mark: 'confirmed',
          note,
          quoteId,
          resultId: d.resultId,
        }),
      );
      closeDraft();
      void sent;
    },
    // 보던 항목의 key·금액 그대로, 그 후보를 읽었을 때의 결과 id 와 함께 보낸다. 그 사이 바뀌었으면 409.
    onFlag: (c, it) =>
      void change(() =>
        endpoints.markPrice(c.id, {
          itemKey: it.key,
          amountKrw: it.amountKrw,
          amountMaxKrw: it.amountMaxKrw,
          mark: 'needs_check',
          note: '',
          quoteId: null,
          resultId: c.lastResultId,
        }),
      ),
    onInterest: (c, interest) => void change(() => endpoints.setInterest(c.id, interest)),
    quotes: records.quotes,
    recordsStale: records.stale !== null,
    recordsLocked: records.busy || records.stale !== null || records.editing !== null,
    onAddRecord: (c) => records.setEditing({ kind: 'new', candidate: { id: c.id, name: c.name } }),
    recordForm: (c) =>
      records.editing?.kind === 'new' && records.editing.candidate?.id === c.id ? (
        <QuoteForm key={`new-${c.id}`} records={records} target={{ kind: 'new', candidate: records.editing.candidate }} />
      ) : null,
    onCloseRecordForm: (c) => records.setEditing((e) => (e?.kind === 'new' && e.candidate?.id === c.id ? null : e)),
  };

  return (
    <Section title="예식장 조사">
      <RequestForm
        wedding={wedding.data}
        weddingFailed={wedding.failed}
        onReloadWedding={wedding.reload}
        budgetKrw={budgetKrw}
        options={data.options}
        request={data.request}
        busy={busy}
        serverMissing={serverMissing}
        onRequest={request}
        onRetry={retry}
      />
      {staleNotice && (
        <div role="alert" className="space-y-2 rounded-lg bg-amber-50 px-3 py-2 ring-1 ring-amber-200">
          <p className="text-sm text-amber-900">{staleNotice}</p>
          <button type="button" disabled={busy} onClick={() => void run(async () => void (await refresh('action')))} className={buttonClass('secondary')}>
            다시 불러오기
          </button>
        </div>
      )}
      {[draftNotice, notice].map(
        (n, i) =>
          n && (
            <p key={i} role="status" className="text-sm text-amber-800">
              {n}
            </p>
          ),
      )}
      {error && <ErrorText>{error}</ErrorText>}
      <Results data={data} actions={actions} />
    </Section>
  );
}

function Results({ data, actions }: { data: VenueResearchView; actions: CardActions }) {
  const { latest, candidates, guestCount } = data;
  if (!latest && candidates.length === 0) return null;
  const shown = candidates.filter((c) => c.interest !== 'excluded');
  const excluded = candidates.filter((c) => c.interest === 'excluded');
  const unverified = latest ? [...latest.notVerified, ...latest.unreachableSources] : [];

  return (
    <div className="space-y-3">
      {latest && <StatsBox stats={latest.stats} />}
      <div className="space-y-2">
        <p className="text-sm font-medium break-words">{actions.stale ? STALE_TEXT : listHeaderText(shown.length, latest?.researchedAt ?? null, latest?.gradeCounts ?? null)}</p>
        {latest?.summary.trim() && <p className="text-sm break-words whitespace-pre-line text-stone-700">{latest.summary}</p>}
        {unverified.length > 0 && (
          <details className="text-sm">
            <summary className="flex min-h-11 cursor-pointer items-center text-stone-600">확인하지 못한 것 {unverified.length}</summary>
            <ul className="list-disc space-y-1 pl-5 text-stone-600">
              {latest!.notVerified.map((s, i) => (
                <li key={`n${i}`} className="break-words">
                  <LinkOrText value={s} />
                </li>
              ))}
              {latest!.unreachableSources.map((s, i) => (
                <li key={`u${i}`} className="break-words">
                  열지 못한 출처: <LinkOrText value={s} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <ul className="space-y-3">
        {shown.map((c) => (
          <CandidateCard key={c.id} candidate={c} guestCount={guestCount} latestResultId={latest?.resultId ?? null} actions={actions} />
        ))}
      </ul>
      {excluded.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-stone-500">제외한 곳 {excluded.length}</p>
          <ul className="divide-y divide-stone-100">
            {excluded.map((c) => (
              <ExcludedRow key={c.id} candidate={c} actions={actions} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
