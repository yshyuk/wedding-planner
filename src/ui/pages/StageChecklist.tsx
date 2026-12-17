import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import type { Todo } from '../../shared/nowTasks.ts';
import type { StageKey } from '../../shared/stages.ts';
import { endpoints, type TodoChange } from '@/ui/api';
import { useLoad } from '@/ui/useLoad';
import { buttonClass, ErrorText, inputClass, LoadFailed, Loading, SAVE_FAILED, Section } from './parts';
import TodoItem from './TodoItem';

export default function StageChecklist({ stageKey }: { stageKey: StageKey }) {
  const { data: todos, setData, failed, reload } = useLoad(() => endpoints.stageTodos(stageKey));
  const [newText, setNewText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doneCount = todos?.filter((t) => t.done).length ?? 0;
  const replace = (next: Todo) => setData((prev) => prev && prev.map((t) => (t.id === next.id ? next : t)));

  async function update(todo: Todo, change: TodoChange) {
    setError(null);
    // 완료 표시는 누르자마자 보이게 먼저 바꾼다
    if (change.done !== undefined) replace({ ...todo, done: change.done });
    try {
      replace(await endpoints.changeTodo(todo.id, change));
      return true;
    } catch {
      replace(todo);
      setError(SAVE_FAILED);
      return false;
    }
  }

  async function remove(todo: Todo) {
    if (!window.confirm(`"${todo.text}" 항목을 지울까요?`)) return;
    setError(null);
    try {
      await endpoints.deleteTodo(todo.id);
      setData((prev) => prev && prev.filter((t) => t.id !== todo.id));
    } catch {
      setError(SAVE_FAILED);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const text = newText.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await endpoints.addTodo(stageKey, text);
      setData((prev) => (prev ? [...prev, created] : [created]));
      setNewText('');
    } catch {
      setError(SAVE_FAILED);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="체크리스트"
      action={
        todos && (
          <span className="text-sm text-stone-500 tabular-nums">
            {doneCount}/{todos.length}
          </span>
        )
      }
    >
      {failed && <LoadFailed onRetry={reload} />}
      {!failed && !todos && <Loading />}
      {todos && (
        <>
          {todos.length > 0 && (
            <ul className="divide-y divide-stone-100 rounded-xl bg-white ring-1 ring-stone-200">
              {todos.map((t) => (
                <TodoItem key={t.id} todo={t} onChange={(c) => update(t, c)} onDelete={() => remove(t)} />
              ))}
            </ul>
          )}
          {error && <ErrorText>{error}</ErrorText>}
          <form onSubmit={add} className="flex gap-2">
            <input
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              placeholder="할 일 추가"
              maxLength={500}
              aria-label="새 할 일"
              className={`${inputClass} min-w-0 flex-1`}
            />
            <button
              type="submit"
              disabled={busy || newText.trim() === ''}
              className={`${buttonClass('primary')} shrink-0`}
            >
              <Plus size={18} aria-hidden />
              추가
            </button>
          </form>
        </>
      )}
    </Section>
  );
}
