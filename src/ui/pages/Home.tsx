import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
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

  if (failed) return <LoadFailed onRetry={reload} />;
  if (!data) return <Loading />;

  // 체크하면 바로 저장한다. 목록에서는 바로 빼지 않고 줄을 그어 둔다(잘못 눌렀을 때 되돌리기 쉽게).
  async function toggle(task: NowTask) {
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
    }
  }

  const noPeriod = data.stages.every((s) => s.window === null);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-xl font-semibold">지금 할 일</h1>
        <p className="text-sm text-stone-500">오늘 {data.today}</p>
      </header>

      <section className="space-y-4">
        {error && <ErrorText>{error}</ErrorText>}
        {data.now.length === 0 && <p className="text-sm text-stone-500">지금 할 일이 없습니다</p>}
        {data.now.map((group) => (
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
                  <DoneToggle done={t.done} label={t.text} onToggle={() => toggle(t)} />
                  <div className="min-w-0 flex-1 py-2.5">
                    <p className={clsx('break-words', t.done && 'text-stone-400 line-through')}>{t.text}</p>
                    {(t.overdue || t.dueMonth) && (
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-stone-500">
                        {t.overdue && (
                          <span className="rounded bg-red-50 px-1.5 py-0.5 font-medium text-red-700">지남</span>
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
        <ol className="divide-y divide-stone-100 rounded-xl bg-white ring-1 ring-stone-200">
          {data.stages.map((s) => (
            <li key={s.key}>
              <StageRow stage={s} />
            </li>
          ))}
        </ol>
      </Section>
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
