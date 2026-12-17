import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import { clsx } from 'clsx';
import { STAGE_STATUSES, type StageKey, type StageStatus, type StageView } from '../../shared/stages.ts';
import { endpoints } from '@/ui/api';
import { useLoad } from '@/ui/useLoad';
import { EditedBy, ErrorText, LoadFailed, Loading, SAVE_FAILED, STATUS_LABEL, windowText } from './parts';
import StageChecklist from './StageChecklist';
import StageGuide from './StageGuide';
import VenueResearch from '@/ui/research/VenueResearch';
import QuoteList from '@/ui/quotes/QuoteList';
import { useQuoteRecords } from '@/ui/quotes/useQuoteRecords';

export default function Stage({ stageKey }: { stageKey: StageKey }) {
  // 단계 하나만 주는 API 가 없어 목록에서 고른다
  const { data, setData, failed, reload } = useLoad(endpoints.stages);
  const [error, setError] = useState<string | null>(null);
  const records = useQuoteRecords(stageKey); // 우리 기록과 이 단계 예산. 후보 카드도 같이 쓴다

  if (failed) return <LoadFailed onRetry={reload} />;
  if (!data) return <Loading />;
  const stage = data.find((s) => s.key === stageKey);
  if (!stage) return <LoadFailed onRetry={reload} />;

  const replace = (next: StageView) => setData((prev) => prev && prev.map((s) => (s.key === next.key ? next : s)));

  async function setStatus(status: StageStatus) {
    if (status === stage!.status) return;
    setError(null);
    try {
      replace(await endpoints.setStageStatus(stageKey, status));
    } catch {
      setError(SAVE_FAILED);
    }
  }

  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <Link to="/" className="-ml-2 inline-flex min-h-11 items-center pr-2 text-sm text-stone-500">
          <ChevronLeft size={18} aria-hidden />
          지금 할 일
        </Link>
        <div className="flex items-baseline justify-between gap-2">
          <h1 className="text-xl font-semibold">{stage.label}</h1>
          <EditedBy by={stage.updatedBy} at={stage.updatedAt} />
        </div>
        <p className="text-sm text-stone-600">
          {stage.window ? (
            <>권장 시기 {windowText(stage.window)}</>
          ) : (
            <>
              희망 시기를 넣으면 권장 시기가 보입니다.{' '}
              <Link to="/settings" className="text-teal-800 underline">
                설정
              </Link>
            </>
          )}
        </p>
        <div role="radiogroup" aria-label="상태" className="grid grid-cols-3 gap-1 rounded-lg bg-stone-100 p-1">
          {STAGE_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              role="radio"
              aria-checked={stage.status === st}
              onClick={() => setStatus(st)}
              className={clsx(
                'min-h-11 rounded-md text-sm',
                stage.status === st ? 'bg-white font-semibold text-teal-800 shadow-sm' : 'text-stone-600',
              )}
            >
              {STATUS_LABEL[st]}
            </button>
          ))}
        </div>
        {error && <ErrorText>{error}</ErrorText>}
      </header>

      <StageGuide stage={stage} onSaved={replace} />
      <StageChecklist stageKey={stageKey} />

      {stage.key === 'venue' && stage.research && <VenueResearch budgetKrw={stage.budgetKrw} records={records} />}
      <QuoteList records={records} />
    </div>
  );
}
