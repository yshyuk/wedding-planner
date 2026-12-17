// 조사 요청. 우리 조건 한 줄, 선택지, 메모(조사에 보내지 않음), [후보 찾기].
// 끝나지 않은 요청이 있으면 버튼 대신 상태 문구와(가능할 때) [다시 요청].
import { useState } from 'react';
import { Link } from 'react-router';
import { clsx } from 'clsx';
import type { OptionCode } from '../../shared/research/options.ts';
import type { WeddingView } from '../../shared/stages.ts';
import { buttonClass, inputClass } from '@/ui/pages/parts';
import { blocksNewRequest, conditionsText, missingConditions, missingText, requestStatusText } from '@/ui/view/researchText';
import type { MissingCondition, RequestView, VenueResearchView } from '@/ui/view/researchTypes';

export const REQUEST_MEMO_MAX = 1000; // routes/research.ts 와 같은 값

type Props = {
  wedding: WeddingView | null;
  weddingFailed: boolean;
  onReloadWedding: () => void;
  budgetKrw: number | null;
  options: VenueResearchView['options'];
  request: RequestView | null;
  busy: boolean;
  serverMissing: MissingCondition[]; // 서버가 400 으로 알려 준 빠진 조건(화면이 본 결혼 정보가 오래됐을 때)
  onRequest: (options: OptionCode[], memo: string) => Promise<boolean>;
  onRetry: (requestId: string) => void;
};

export default function RequestForm({ wedding, weddingFailed, onReloadWedding, budgetKrw, options, request, busy, serverMissing, onRequest, onRetry }: Props) {
  const [picked, setPicked] = useState<OptionCode[]>([]);
  const [memo, setMemo] = useState('');

  const status = request ? requestStatusText(request) : null;
  const blocked = request !== null && blocksNewRequest(request.status);
  const missing = wedding ? [...new Set([...missingConditions(wedding), ...serverMissing])] : [];

  const toggle = (code: OptionCode) => setPicked((p) => (p.includes(code) ? p.filter((c) => c !== code) : [...p, code]));

  async function submit() {
    if (await onRequest(picked, memo)) {
      setPicked([]);
      setMemo('');
    }
  }

  return (
    <div className="space-y-3 rounded-xl bg-white px-4 py-3 ring-1 ring-stone-200">
      <p className="text-sm">
        <span className="mr-2 text-xs font-semibold text-stone-500">우리 조건</span>
        {wedding ? conditionsText(wedding, budgetKrw) : weddingFailed ? '결혼 정보를 불러오지 못했습니다' : '불러오는 중...'}
      </p>
      {!wedding && weddingFailed && (
        <button type="button" onClick={onReloadWedding} className={buttonClass('secondary')}>
          다시 시도
        </button>
      )}

      {request && status && request.status !== 'done' && (
        <div className="space-y-2" role="status">
          <p className={clsx('text-sm', request.status === 'failed' || request.status === 'interrupted' || request.researcherStale ? 'text-amber-800' : 'text-stone-700')}>
            {status.text}
          </p>
          {request.memo.trim() && <p className="text-xs break-words whitespace-pre-line text-stone-500">메모: {request.memo}</p>}
          {status.canRetry && (
            <button type="button" disabled={busy} onClick={() => onRetry(request.id)} className={buttonClass('secondary')}>
              다시 요청
            </button>
          )}
        </div>
      )}

      {!blocked && (
        <>
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-stone-500">찾을 때 볼 것</legend>
            <div className="flex flex-wrap gap-2">
              {options.map((o) => {
                const on = picked.includes(o.code);
                return (
                  <button
                    key={o.code}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(o.code)}
                    className={clsx(
                      'min-h-11 rounded-full px-3 text-sm ring-1',
                      on ? 'bg-teal-700 text-white ring-teal-700' : 'bg-white text-stone-700 ring-stone-300',
                    )}
                  >
                    {o.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-stone-500">메모</span>
            <textarea value={memo} maxLength={REQUEST_MEMO_MAX} rows={2} onChange={(e) => setMemo(e.target.value)} className={inputClass} />
            <span className="block text-xs text-stone-500">메모는 조사에 쓰이지 않습니다</span>
          </label>
          {missing.length > 0 && (
            <p className="text-sm text-amber-800">
              빠진 조건: {missingText(missing)}{' '}
              <Link to="/settings" className="text-teal-800 underline">
                설정에서 넣기
              </Link>
            </p>
          )}
          <button type="button" disabled={busy || !wedding || missing.length > 0} onClick={submit} className={clsx(buttonClass('primary'), 'w-full')}>
            후보 찾기
          </button>
        </>
      )}
    </div>
  );
}
