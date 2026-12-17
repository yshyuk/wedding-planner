// 후보 업체 한 곳. 접힌 상태에서는 이름·대표 금액·등급·확인 필요 수, 펼치면 줄별 결과·가격 항목·홀·출처·물어볼 것.
// 조사 결과의 글은 모두 React 텍스트로만 그리고, 주소는 SafeLink(http/https 만 링크)로만 그린다.
// 금액은 API 의 pricing(프로그램이 계산한 값)과 항목 금액을 formatManwon 으로 쓰기만 한다.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { clsx } from 'clsx';
import { ChevronDown } from 'lucide-react';
import type { Quote } from '../../shared/budget.ts';
import type { EffectiveItem } from '../../shared/research/marks.ts';
import type { LineResult, RequiredExtra } from '../../shared/research/pricing.ts';
import { formatManwon } from '../../shared/money.ts';
import { buttonClass, inputClass, SafeLink } from '@/ui/pages/parts';
import {
  amountText,
  candidateResearchedText,
  capacityNote,
  confirmTargetText,
  gradeLabel,
  headlineText,
  kindLabel,
  markActionFor,
  missingKindLabel,
  previousConfirmationText,
  requiredExtraLine,
  requiredExtraNote,
  seasonLabel,
  shortDate,
  unitLabel,
  type ConfirmDraft,
} from '@/ui/view/researchText';
import { candidateRecordSummary, compareLatest, confirmQuoteId, linkTargetText } from '@/ui/view/quoteText';
import type { CandidateView, Interest } from '@/ui/view/researchTypes';

export const MARK_NOTE_MAX = 1000; // routes/candidates.ts 와 같은 값
export const STALE_TEXT = '다시 불러와야 합니다';

// 목록 전체가 함께 쓰는 상태와 동작(VenueResearch 가 가진다)
export type CardActions = {
  disabled: boolean; // 요청 중이거나 다시 불러와야 할 때 모든 버튼을 끈다
  stale: boolean; // 변경 뒤 다시 불러오지 못함: 총액을 숨긴다
  draft: ConfirmDraft | null; // 열려 있는 [상담에서 확인함] 확인 블록(한 번에 하나)
  draftNote: string;
  onDraftNote: (note: string) => void;
  onOpenConfirm: (c: CandidateView, item: EffectiveItem) => void;
  onCloseConfirm: () => void; // 보내지 않고 닫는다. 열린 블록이 없으면 아무 일도 하지 않는다

  onSubmitConfirm: () => void;
  onFlag: (c: CandidateView, item: EffectiveItem) => void;
  onInterest: (c: CandidateView, interest: Interest) => void;

  // 우리 기록(견적·계약). quotes 는 이 단계의 기록(처음 불러오기 전이나 실패면 null), recordsStale 이면 요약을 숨긴다.
  quotes: Quote[] | null;
  recordsStale: boolean;
  recordsLocked: boolean; // 기록 요청 중이거나 다른 기록 입력이 열려 있음
  onAddRecord: (c: CandidateView) => void;
  recordForm: (c: CandidateView) => ReactNode; // 이 후보에서 연 기록 입력(없으면 null)
  onCloseRecordForm: (c: CandidateView) => void; // 이 후보에서 연 입력이 열려 있으면 닫는다
  onDraftQuote: (quoteId: string | null) => void; // 확인 블록에서 연결할 상담 기록을 바꾼다
};

type Props = {
  candidate: CandidateView;
  guestCount: number | null;
  latestResultId: string | null; // 최근 조사 결과. 이 후보의 결과가 아니면 "이번 조사에 없던 곳"
  actions: CardActions;
};

// 결과에서 온 주소·글 한 줄. http/https 주소면 링크, 아니면 글자.
export function LinkOrText({ value }: { value: string }) {
  return (
    <SafeLink href={value} className="break-all">
      {value}
    </SafeLink>
  );
}

const smallButton =
  'inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg px-3 text-sm font-medium ring-1 disabled:opacity-50';

export default function CandidateCard({ candidate: c, guestCount, latestResultId, actions }: Props) {
  const [open, setOpen] = useState(false);
  const { disabled: busy, stale, onInterest } = actions;

  // 이 카드에 열린 확인 블록은 카드가 그것을 그리지 못하게 되면(접힘·사라짐) 닫는다
  const hasDraft = actions.draft?.candidateId === c.id;
  const closeRef = useRef(actions.onCloseConfirm);
  closeRef.current = actions.onCloseConfirm;
  useEffect(() => {
    if (!hasDraft) return;
    return () => closeRef.current();
  }, [hasDraft]);
  const toggle = () => {
    if (open && hasDraft) actions.onCloseConfirm();
    setOpen(!open);
  };
  const bodyId = `candidate-${c.id}`;
  const liked = c.interest === 'liked';
  const extraNote = requiredExtraNote(c.pricing);
  const recordSummary = actions.recordsStale ? STALE_TEXT : actions.quotes ? candidateRecordSummary(actions.quotes, c.id) : null;
  const form = actions.recordForm(c);
  // 이 카드에서 연 기록 입력은 카드가 사라지면(제외·목록에서 빠짐) 닫는다. 안 그러면 보이지 않는 입력이 다른 버튼을 막는다.
  const hasForm = form !== null;
  const closeFormRef = useRef(() => actions.onCloseRecordForm(c));
  closeFormRef.current = () => actions.onCloseRecordForm(c);
  useEffect(() => {
    if (!hasForm) return;
    return () => closeFormRef.current();
  }, [hasForm]);

  return (
    <li className="rounded-xl bg-white ring-1 ring-stone-200">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        onClick={toggle}
        className="flex min-h-11 w-full items-start gap-2 px-4 pt-3 text-left"
      >
        <span className="min-w-0 flex-1 space-y-1">
          <span className="block font-semibold break-words">
            {c.name}
            {c.area && <span className="ml-1 text-sm font-normal text-stone-500">({c.area})</span>}
          </span>
          <span
            className={clsx(
              'block text-sm break-words',
              stale
                ? 'text-stone-500'
                : guestCount === null
                  ? 'text-stone-600'
                  : c.pricing.headline.status === 'held'
                    ? 'text-amber-800'
                    : 'font-medium text-stone-800',
            )}
          >
            {stale ? STALE_TEXT : headlineText(c.pricing, guestCount)}
            {!stale && extraNote && <span className="font-normal text-amber-800"> · {extraNote}</span>}
          </span>
          {!stale && (
            <span className="block text-xs text-stone-500">
              {gradeLabel(c.pricing.grade)}
              {c.pricing.needsCheckCount > 0 && <span className="text-amber-800"> · 확인 필요 {c.pricing.needsCheckCount}</span>}
              {' · '}
              {candidateResearchedText(c, latestResultId)}
            </span>
          )}
        </span>
        <ChevronDown size={20} aria-hidden className={clsx('mt-1 shrink-0 text-stone-400', open && 'rotate-180')} />
        <span className="sr-only">{open ? '접기' : '펼치기'}</span>
      </button>

      <div className="flex gap-2 px-4 pt-2 pb-3">
        <button
          type="button"
          aria-pressed={liked}
          disabled={busy}
          onClick={() => onInterest(c, liked ? 'none' : 'liked')}
          className={clsx(smallButton, liked ? 'bg-teal-700 text-white ring-teal-700' : 'bg-white text-stone-700 ring-stone-300')}
        >
          관심
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onInterest(c, 'excluded')}
          className={clsx(smallButton, 'bg-white text-stone-700 ring-stone-300')}
        >
          제외
        </button>
        <button
          type="button"
          disabled={actions.recordsLocked || actions.quotes === null}
          onClick={() => actions.onAddRecord(c)}
          className={clsx(smallButton, 'bg-white text-stone-700 ring-stone-300')}
        >
          기록 추가
        </button>
      </div>
      {recordSummary && <p className="px-4 pb-3 text-xs text-stone-600">{recordSummary}</p>}
      {form && <div className="px-4 pb-4">{form}</div>}

      {open && stale && (
        // 다시 불러오지 못한 동안에는 그 데이터에 기대는 것(총액·항목 상태·표시)을 지금 값처럼 보여 주지 않는다
        <div id={bodyId} className="border-t border-stone-100 px-4 py-4 text-sm text-stone-500">
          {STALE_TEXT}
        </div>
      )}
      {open && !stale && (
        <div id={bodyId} className="space-y-5 border-t border-stone-100 px-4 py-4 text-sm">
          <Lines lines={c.pricing.lines} guestCount={guestCount} />
          <RequiredExtras extras={c.pricing.requiredNotInTotal} />
          <Items candidate={c} actions={actions} />
          <Halls candidate={c} guestCount={guestCount} />
          {c.basics.trim() && <p className="break-words whitespace-pre-line text-stone-700">{c.basics}</p>}
          <p>
            <SafeLink href={c.reviewSearchUrl}>후기 찾아보기 ↗</SafeLink>
          </p>
          {c.sources.length > 0 && (
            <Block title={`출처 ${c.sources.length}`}>
              <ul className="space-y-1">
                {c.sources.map((s, i) => (
                  <li key={i}>
                    <LinkOrText value={s} />
                  </li>
                ))}
              </ul>
            </Block>
          )}
          {c.questions.length > 0 && (
            <Block title={`물어볼 것 ${c.questions.length}`}>
              <ul className="list-disc space-y-1 pl-5">
                {c.questions.map((q, i) => (
                  <li key={i} className="break-words">
                    {q}
                  </li>
                ))}
              </ul>
            </Block>
          )}
        </div>
      )}
    </li>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-xs font-semibold text-stone-500">{title}</h3>
      {children}
    </section>
  );
}

// 줄별 결과. 보류된 줄은 합계 대신 "확인된 것"(confirmedKrw)과 보류 항목의 값·이유, 빠진 필수 항목.
function Lines({ lines, guestCount }: { lines: LineResult[]; guestCount: number | null }) {
  if (guestCount === null) {
    return (
      <p className="text-stone-600">
        하객 수를 넣으면 총액을 계산합니다.{' '}
        <Link to="/settings" className="text-teal-800 underline">
          설정
        </Link>
      </p>
    );
  }
  if (lines.length === 0) return <p className="text-stone-600">총액을 계산할 줄이 없습니다</p>;
  return (
    <Block title={`총액 (하객 ${guestCount.toLocaleString('en-US')}명)`}>
      <ul className="space-y-2">
        {lines.map((l, i) => (
          <li key={i} className="rounded-lg bg-stone-50 px-3 py-2">
            {l.status === 'computed' ? (
              <p className="flex flex-wrap justify-between gap-x-2">
                <span className="break-words">{l.label}{l.minimumGuests && ` · 식대 보증 ${l.minimumGuests}명`}</span>
                <span className="font-medium">{formatManwon(l.amountKrw)}</span>
              </p>
            ) : (
              <div className="space-y-1">
                <p className="flex flex-wrap justify-between gap-x-2">
                  <span className="break-words">{l.label}</span>
                  <span className="font-medium text-amber-800">계산 보류</span>
                </p>
                <p className="text-stone-600">{l.lineReason ?? `확인된 것 ${formatManwon(l.confirmedKrw)}`}</p>
                {l.heldItems.map((h) => (
                  <p key={h.key} className="break-words text-stone-700">
                    <span className="text-amber-800">확인 필요</span> {h.label} {amountText(h)} — {h.reason}
                  </p>
                ))}
                {l.missingKinds.length > 0 && (
                  <p className="flex flex-wrap gap-1">
                    {l.missingKinds.map((k) => (
                      <span key={k} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-800 ring-1 ring-amber-200">
                        {missingKindLabel(k)}
                      </span>
                    ))}
                  </p>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Block>
  );
}

// 어느 총액 줄에도 들지 않은 필수 비용. 총액에 더하지 않고 따로 적는다(설계서 §6.3, 최종 검토 I3).
function RequiredExtras({ extras }: { extras: RequiredExtra[] }) {
  if (extras.length === 0) return null;
  return (
    <Block title="총액에 들지 않은 필수 비용">
      <ul className="space-y-1">
        {extras.map((r) => (
          <li key={r.key} className={clsx('break-words', r.needsCheck ? 'text-amber-800' : 'text-stone-700')}>
            {requiredExtraLine(r)}
          </li>
        ))}
      </ul>
      <p className="text-xs text-stone-500">위 총액에는 더하지 않았습니다</p>
    </Block>
  );
}

// 가격 항목. 넓은 표 대신 항목마다 줄을 쌓는다(390px 에서 가로 스크롤 없음).
function Items({ candidate: c, actions }: { candidate: CandidateView; actions: CardActions }) {
  if (c.items.length === 0) return null;
  const hallName = (key: string | null) => (key === null ? null : (c.halls.find((h) => h.key === key)?.name ?? key));
  return (
    <Block title="가격 항목">
      <ul className="divide-y divide-stone-100">
        {c.items.map((it) => {
          const action = markActionFor(it);
          const meta = [kindLabel(it.kind), hallName(it.hallKey), seasonLabel(it.season), it.condition.trim(), unitLabel(it.unit)].filter(
            (x): x is string => !!x,
          );
          return (
            <li key={it.key} className="space-y-1 py-2.5">
              <p className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="min-w-0 break-words">{it.label}</span>
                <span className={clsx('font-medium', it.held && 'text-amber-800')}>{amountText(it)}</span>
              </p>
              <p className="text-xs break-words text-stone-500">{meta.join(' · ')}</p>
              <p className="text-xs break-words text-stone-500">
                {gradeLabel(it.grade)}
                {it.asOf && <> · 기준 {it.asOf}</>}
                {it.sourceUrl && (
                  <>
                    {' · '}
                    <SafeLink href={it.sourceUrl}>근거</SafeLink>
                  </>
                )}
              </p>
              {it.grade === 'republished' && (it.republishedBy || it.claimedOrigin) && (
                <p className="text-xs break-words text-stone-500">
                  옮겨 실은 곳 {it.republishedBy ? <LinkOrText value={it.republishedBy} /> : '미확인'} · 원문이라고 밝힌 곳{' '}
                  {it.claimedOrigin ? <LinkOrText value={it.claimedOrigin} /> : '미확인'}
                </p>
              )}
              {it.role === 'optional' && <p className="text-xs text-stone-500">선택 항목(총액에 넣지 않음)</p>}
              {it.held && it.heldReason && (
                <p className="break-words text-amber-800">확인 필요 — {it.heldReason}</p>
              )}
              {it.previousConfirmation && <p className="text-xs text-stone-600">{previousConfirmationText(it.previousConfirmation)}</p>}
              {!it.held && it.appliedMark?.mark === 'confirmed' && (
                <p className="text-xs text-teal-800">상담에서 확인함 ({shortDate(it.appliedMark.createdAt)})</p>
              )}
              {actions.draft?.candidateId === c.id && actions.draft.itemKey === it.key ? (
                <ConfirmBlock candidate={c} item={it} actions={actions} />
              ) : (
                action && (
                  <button
                    type="button"
                    disabled={actions.disabled || actions.draft !== null}
                    onClick={() => (action === 'confirm' ? actions.onOpenConfirm(c, it) : actions.onFlag(c, it))}
                    className={buttonClass('secondary')}
                  >
                    {action === 'confirm' ? '상담에서 확인함' : '확인 필요로 표시'}
                  </button>
                )
              )}
            </li>
          );
        })}
      </ul>
    </Block>
  );
}

// [상담에서 확인함]을 누르면 그 항목 줄 안에 열린다. 보낼 값은 열 때 붙잡아 둔 draft 다.
function ConfirmBlock({ candidate: c, item, actions }: { candidate: CandidateView; item: EffectiveItem; actions: CardActions }) {
  const noteId = `confirm-note-${c.id}-${item.key}`;
  const linkId = `confirm-link-${c.id}-${item.key}`;
  // 이 후보의 기록, 최근 것부터(고르기 전에는 첫 번째가 기본값). 목록이 낡았거나 없으면 옛 기록을 보여 주지 않는다.
  const recordsUsable = !actions.recordsStale && actions.quotes !== null;
  const own = recordsUsable ? actions.quotes!.filter((q) => q.candidateId === c.id).sort(compareLatest) : [];
  const chosenId = actions.draft ? confirmQuoteId(actions.draft, actions.quotes, actions.recordsStale) : null;
  const chosen = own.find((q) => q.id === chosenId) ?? null;
  return (
    <div className="space-y-2 rounded-lg bg-teal-50 p-3 ring-1 ring-teal-200">
      <p className="font-medium">상담에서 이 금액을 확인했나요?</p>
      <p className="break-words text-stone-700">{confirmTargetText(c.halls, item)}</p>
      {!recordsUsable ? (
        <p className="text-xs text-stone-600">연결할 상담 기록: 기록을 다시 불러와야 합니다(연결하지 않고 보냅니다)</p>
      ) : own.length === 0 ? (
        <p className="text-xs text-stone-600">연결할 상담 기록: 없음</p>
      ) : (
        <div className="space-y-1">
          <p className="text-xs text-stone-700">
            연결할 상담 기록: {chosen ? linkTargetText(chosen) : chosenId === null ? '연결 안 함' : '지금 목록에 없는 기록'}
          </p>
          <label htmlFor={linkId} className="sr-only">
            연결할 상담 기록 고르기
          </label>
          <select id={linkId} value={chosenId ?? ''} onChange={(e) => actions.onDraftQuote(e.target.value === '' ? null : e.target.value)} className={inputClass}>
            {chosenId !== null && !chosen && (
              <option value={chosenId} disabled>
                지금 목록에 없는 기록
              </option>
            )}
            {own.map((q) => (
              <option key={q.id} value={q.id}>
                {linkTargetText(q)}
              </option>
            ))}
            <option value="">연결 안 함</option>
          </select>
        </div>
      )}
      <label htmlFor={noteId} className="block text-xs text-stone-600">
        메모(선택)
      </label>
      <textarea
        id={noteId}
        rows={2}
        maxLength={MARK_NOTE_MAX}
        value={actions.draftNote}
        onChange={(e) => actions.onDraftNote(e.target.value)}
        className={inputClass}
      />
      <div className="flex gap-2">
        <button type="button" disabled={actions.disabled} onClick={actions.onSubmitConfirm} className={buttonClass('primary')}>
          확인
        </button>
        <button type="button" onClick={actions.onCloseConfirm} className={buttonClass('secondary')}>
          취소
        </button>
      </div>
    </div>
  );
}

function Halls({ candidate: c, guestCount }: { candidate: CandidateView; guestCount: number | null }) {
  if (c.halls.length === 0) return null;
  return (
    <Block title="홀과 수용 인원">
      <ul className="space-y-1">
        {c.halls.map((h) => {
          const note = capacityNote(h, guestCount);
          return (
            <li key={h.key}>
              <p className="flex flex-wrap justify-between gap-x-2">
                <span className="break-words">{h.name}</span>
                <span className="text-stone-600">
                  {h.capacity === null ? '미확인' : `${h.capacity.toLocaleString('en-US')}명${h.capacityVerified ? '' : ' (미확인)'}`}
                </span>
              </p>
              {note && <p className="text-xs text-amber-800">{note}</p>}
            </li>
          );
        })}
      </ul>
    </Block>
  );
}

// 제외한 후보: 목록 맨 아래 한 줄
export function ExcludedRow({ candidate: c, actions }: { candidate: CandidateView; actions: CardActions }) {
  const { disabled: busy, onInterest } = actions;
  return (
    <li className="flex items-center justify-between gap-2 py-1">
      <span className="min-w-0 truncate text-sm text-stone-500">{c.name}</span>
      <button type="button" disabled={busy} onClick={() => onInterest(c, 'none')} className={clsx(smallButton, 'bg-white text-stone-700 ring-stone-300')}>
        되돌리기
      </button>
    </li>
  );
}
