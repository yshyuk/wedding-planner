import { useState } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import { clsx } from 'clsx';
import type { Todo, TodoAssignee } from '../../shared/nowTasks.ts';
import type { TodoChange } from '@/ui/api';
import { useAuth } from '@/ui/auth';
import { buttonClass, DoneToggle, EditedBy, inputClass } from './parts';

// 할 일 한 줄. 펼치면 담당·메모·삭제.
export default function TodoItem({
  todo,
  onChange,
  onDelete,
}: {
  todo: Todo;
  onChange: (change: TodoChange) => Promise<boolean>;
  onDelete: () => void;
}) {
  const { user, partner } = useAuth();
  const [open, setOpen] = useState(false);
  const [memo, setMemo] = useState(todo.memo);

  // 담당은 보는 사람 기준으로 "나 / 상대 / 같이"
  const assignees: { value: TodoAssignee; label: string }[] = [
    { value: user.id, label: '나' },
    { value: partner.id, label: '상대' },
    { value: 'both', label: '같이' },
  ];
  const assigneeLabel = assignees.find((a) => a.value === todo.assignee)?.label;

  return (
    <li className="py-1 pr-1 pl-1">
      <div className="flex items-start gap-1">
        <DoneToggle done={todo.done} label={todo.text} onToggle={() => onChange({ done: !todo.done })} />
        <div className="min-w-0 flex-1 py-2.5">
          <p className={clsx('break-words', todo.done && 'text-stone-400 line-through')}>{todo.text}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-500">
            {assigneeLabel && <span className="font-medium text-teal-800">담당 {assigneeLabel}</span>}
            {todo.dueMonthsBefore !== null && <span>예식 {todo.dueMonthsBefore}개월 전까지</span>}
            {todo.memo && !open && <span className="max-w-full truncate">메모: {todo.memo}</span>}
          </p>
          <EditedBy by={todo.updatedBy} at={todo.updatedAt} className="mt-0.5 block" />
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={open ? '접기' : '담당·메모·삭제 펼치기'}
          className="flex size-11 shrink-0 items-center justify-center text-stone-400"
        >
          <ChevronDown size={20} className={clsx(open && 'rotate-180')} aria-hidden />
        </button>
      </div>

      {open && (
        <div className="space-y-3 pt-1 pr-3 pb-3 pl-12">
          <div role="radiogroup" aria-label="담당" className="grid grid-cols-3 gap-1 rounded-lg bg-stone-100 p-1">
            {assignees.map((a) => {
              const selected = todo.assignee === a.value;
              return (
                <button
                  key={a.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  // 고른 것을 다시 누르면 담당을 비운다
                  onClick={() => onChange({ assignee: selected ? null : a.value })}
                  className={clsx(
                    'min-h-11 rounded-md text-sm',
                    selected ? 'bg-white font-semibold text-teal-800 shadow-sm' : 'text-stone-600',
                  )}
                >
                  {a.label}
                </button>
              );
            })}
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-stone-500">메모</span>
            <textarea
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              onBlur={() => memo !== todo.memo && onChange({ memo })}
              maxLength={5000}
              rows={3}
              className={inputClass}
            />
          </label>
          <button type="button" onClick={onDelete} className={buttonClass('danger')}>
            <Trash2 size={16} aria-hidden />
            지우기
          </button>
        </div>
      )}
    </li>
  );
}
