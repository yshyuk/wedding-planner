import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Check, ArrowDown } from 'lucide-react';
import { clsx } from 'clsx';
import type { NowTask } from '../../shared/nowTasks.ts';
import { STAGES, type StageKey } from '../../shared/stages.ts';
import { endpoints, type HomeData, type HomeStage } from '@/ui/api';
import { useLoad } from '@/ui/useLoad';
import { DoneToggle, ErrorText, LoadFailed, Loading, SAVE_FAILED, Section, StatusBadge, windowText } from './parts';

const stageLabel = (key: StageKey) => STAGES.find((s) => s.key === key)?.label ?? key;

export default function Home() {
  const { data, setData, failed, reload } = useLoad(endpoints.home);
  const [error, setError] = useState<string | null>(null);

  const [pending, setPending] = useState<Set<string>>(new Set());
  const [overdueOnly, setOverdueOnly] = useState(false);

  if (failed) return <LoadFailed onRetry={reload} />;
  if (!data) return <Loading />;

  // 체크하면 바로 저장한다. 목록에서는 바로 빼지 않고 줄을 그어 둔다(잘못 눌렀을 때 되돌리기 쉽게).
  async function toggle(task: NowTask) {
    if (pending.has(task.id)) return;
    setPending((ids) => new Set(ids).add(task.id));
    const done = !task.done;
    const patch = (d: boolean) => (prev: HomeData | null) =>
      prev && {
        ...prev,
        now: prev.now.map((g) => ({ ...g, items: g.items.map((t) => (t.id === task.id ? { ...t, done: d } : t)) })),
        stages: prev.stages.map((s) =>
          s.key === task.stageKey ? { ...s, todoDone: s.todoDone + (d ? 1 : -1) } : s,
        ),
      };
    setError(null);
    setData(patch(done));
    try {
      await endpoints.changeTodo(task.id, { done });
    } catch {
      setData(patch(!done));
      setError(SAVE_FAILED);
    } finally {
      setPending((ids) => {
        const next = new Set(ids);
        next.delete(task.id);
        return next;
      });
    }
  }

  const noPeriod = data.stages.every((s) => s.window === null);

  const total = data.stages.reduce((count, s) => count + s.todoTotal, 0);
  const done = data.stages.reduce((count, s) => count + s.todoDone, 0);
  const tasks = data.now.flatMap((g) => g.items);
  const remaining = tasks.filter((t) => !t.done);
  const late = remaining.filter((t) => t.overdue).length;
  const groups = overdueOnly
    ? data.now.map((g) => ({ ...g, items: g.items.filter((t) => t.overdue) })).filter((g) => g.items.length)
    : data.now;

  return (
    <div className="planner-entry preparation-grid">
      <header className="preparation">
        <svg aria-hidden="true" className="rings" viewBox="0 0 160 126" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="62" cy="61" r="36" />
          <circle cx="62" cy="61" r="32" strokeWidth=".6" />
          <circle cx="102" cy="77" r="36" />
          <circle cx="102" cy="77" r="32" strokeWidth=".6" />
          <path d="M101 10q1 13 11 14-10 1-11 14-1-13-11-14 10-1 11-14ZM27 83q1 9 8 10-7 1-8 10-1-9-8-10 7-1 8-10Z" fill="currentColor"/>
        </svg>
        <time dateTime={data.today} className="text-sm text-teal-50">{data.today.replaceAll('-', '. ')}</time>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">우리의 결혼 준비</h1>
        <a href="#timeline" className="mt-6 flex min-h-11 items-center justify-between gap-2 text-sm">
          <span aria-live="polite">{total ? `할 일 ${total}개 중 ${done}개 완료` : '단계별 할 일 보기'}</span>
          <ArrowDown size={16} aria-hidden />
        </a>
        {total > 0 && <div className="meter" aria-hidden><div style={{ width: `${100 * done / total}%`}} /></div>}
      </header>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{overdueOnly ? '기한 지난 일' : '지금 할 일'} <span className="text-teal-800">{overdueOnly ? late : remaining.length}</span></h2>
          {(late > 0 || overdueOnly) && (
            <button type="button" className="late-filter" aria-pressed={overdueOnly} onClick={() => setOverdueOnly(!overdueOnly)}>
              {overdueOnly ? '전체 보기' : `기한 지난 일 ${late}개`}
            </button>
          )}
        </div>
        {error && <ErrorText>{error}</ErrorText>}
        {data.now.length === 0 && <p className="text-sm text-stone-600">지금 할 일이 없습니다</p>}
        {groups.map((group) => (
          <div key={group.stageKey} className="rounded-xl bg-white ring-1 ring-stone-200">
            <Link
              to={`/stage/${group.stageKey}`}
              className="flex min-h-11 items-center justify-between border-b border-stone-100 px-4 text-sm font-semibold"
            >
              {stageLabel(group.stageKey)}
              <ChevronRight size={18} className="text-stone-400" aria-hidden />
            </Link>
            <ul>
              {group.items.map((t) => (
                <li key={t.id} className="flex items-start gap-1 py-1 pr-4 pl-1">
                  <DoneToggle done={t.done} disabled={pending.has(t.id)} label={t.text} onToggle={() => toggle(t)} />
                  <div className="min-w-0 flex-1 py-2.5">
                    <p className={clsx('break-words', t.done && 'text-stone-400 line-through')}>{t.text}</p>
                    {(t.overdue || t.dueMonth) && (
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-stone-500">
                        {t.overdue && !t.done && (
                          <span className="rounded bg-red-50 px-1.5 py-0.5 font-medium text-red-700">기한 지남</span>
                        )}
                        {t.dueMonth && <span>{t.dueMonth}까지</span>}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <div id="timeline" className="scroll-mt-5">
        <Section title="전체 순서">
          {noPeriod && (
            <Link
              to="/settings"
              className="flex min-h-11 items-center justify-between rounded-lg bg-teal-50 px-4 text-sm text-teal-900"
            >
              희망 시기 넣으러 가기
              <ChevronRight size={18} aria-hidden />
            </Link>
          )}
          <ol className="stage-timeline">
            {data.stages.map((s, i) => (
              <li key={s.key} data-state={s.status}>
                <span className="stage-index" aria-hidden>{s.status === 'done' ? <Check size={16} /> : i + 1}</span>
                <StageRow stage={s} />
              </li>
            ))}
          </ol>
        </Section>
      </div>
    </div>
  );
}

function StageRow({ stage: s }: { stage: HomeStage }) {
  return (
    <Link to={`/stage/${s.key}`} className="flex min-h-14 items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2">
          <span className="font-medium">{s.label}</span>
          <StatusBadge status={s.status} />
        </div>
        <p className="text-xs text-stone-500">
          {s.window ? `권장 시기 ${windowText(s.window)}` : '희망 시기를 넣으면 권장 시기가 보입니다'}
        </p>
      </div>
      <span className="shrink-0 text-sm text-stone-500 tabular-nums">
        {s.todoDone}/{s.todoTotal}
      </span>
      <ChevronRight size={18} className="shrink-0 text-stone-400" aria-hidden />
    </Link>
  );
}
