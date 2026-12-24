// 여러 화면이 같이 쓰는 작은 조각들
import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { Check } from 'lucide-react';
import { isHttpUrl } from '../../shared/url.ts';
import type { RecommendedWindow, StageStatus } from '../../shared/stages.ts';
import type { UserId } from '../../shared/types.ts';
import { useAuth } from '@/ui/auth';

export const STATUS_LABEL: Record<StageStatus, string> = {
  not_started: '시작 전',
  in_progress: '진행 중',
  done: '완료',
};

export function StatusBadge({ status }: { status: StageStatus }) {
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium',
        status === 'in_progress' && 'bg-teal-50 text-teal-800 ring-1 ring-teal-200',
        status === 'done' && 'bg-stone-100 text-stone-500',
        status === 'not_started' && 'bg-white text-stone-500 ring-1 ring-stone-200',
      )}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

export function windowText(w: RecommendedWindow): string {
  return `${w.from} ~ ${w.to}${w.approximate ? ' (대략)' : ''}`;
}

const KST_TIME = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

// "누가 · 언제(KST)". 아무도 고치지 않은 초안이면 "초안".
export function EditedBy({ by, at, className }: { by: UserId | null; at: number; className?: string }) {
  const { user, partner } = useAuth();
  const name = by === null ? '초안' : by === user.id ? user.name : by === partner.id ? partner.name : by;
  return (
    <span className={clsx('text-xs text-stone-400', className)}>
      {name} · {KST_TIME.format(at)}
    </span>
  );
}

// 링크는 http/https 주소(isHttpUrl)만 <a> 로. 그 밖에는 글자만 보여 준다.
export function SafeLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  if (!isHttpUrl(href)) return <span className={className}>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={clsx('text-teal-800 underline underline-offset-2', className)}>
      {children}
    </a>
  );
}

// 완료 표시. 누르는 곳은 44px 정사각형, 보이는 상자는 그 안에 작게.
export function DoneToggle({ done, label, onToggle, disabled }: { disabled?: boolean; done: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      disabled={disabled}
      aria-label={label}
      onClick={onToggle}
      className="flex size-11 shrink-0 items-center justify-center"
    >
      <span
        className={clsx(
          'flex size-6 items-center justify-center rounded-md border-2',
          done ? 'border-teal-700 bg-teal-700 text-white' : 'border-stone-300 bg-white',
        )}
      >
        {done && <Check size={16} strokeWidth={3} aria-hidden />}
      </span>
    </button>
  );
}

export function Loading() {
  return <p className="py-10 text-center text-sm text-stone-400">불러오는 중...</p>;
}

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="space-y-3 py-10 text-center">
      <p className="text-sm text-stone-600">불러오지 못했습니다</p>
      <button type="button" onClick={onRetry} className={buttonClass('secondary')}>
        다시 시도
      </button>
    </div>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm text-red-700">
      {children}
    </p>
  );
}

export const SAVE_FAILED = '저장하지 못했습니다. 다시 시도해 주세요';

export function buttonClass(kind: 'primary' | 'secondary' | 'danger' = 'primary') {
  return clsx(
    'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-medium disabled:opacity-50',
    kind === 'primary' && 'bg-teal-700 text-white active:bg-teal-800',
    kind === 'secondary' && 'bg-white text-stone-700 ring-1 ring-stone-300 active:bg-stone-100',
    kind === 'danger' && 'bg-white text-red-700 ring-1 ring-red-200 active:bg-red-50',
  );
}

export const inputClass =
  'w-full min-h-11 rounded-lg border border-stone-300 bg-white px-3 py-2 text-base outline-none focus:border-teal-600';

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
