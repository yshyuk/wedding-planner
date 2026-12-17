import { useState } from 'react';
import type { Guide, StageView } from '../../shared/stages.ts';
import { ApiError, endpoints } from '@/ui/api';
import { buttonClass, ErrorText, inputClass, SafeLink, SAVE_FAILED, Section } from './parts';

type ListKey = 'decide' | 'lookInto' | 'cautions' | 'questions';
type GroupKey = ListKey | 'costRange';

const GROUPS: { key: GroupKey; title: string }[] = [
  { key: 'decide', title: '이 단계에서 정할 것' },
  { key: 'lookInto', title: '알아볼 것' },
  { key: 'costRange', title: '보통 드는 비용' },
  { key: 'cautions', title: '계약할 때 주의할 점' },
  { key: 'questions', title: '상담 때 물어볼 것' },
];

const isList = (k: GroupKey): k is ListKey => k !== 'costRange';

// 안내는 React 텍스트로만 그린다. 비어 있는 묶음은 보여 주지 않는다.
export default function StageGuide({ stage, onSaved }: { stage: StageView; onSaved: (s: StageView) => void }) {
  const [editing, setEditing] = useState(false);
  const { guide } = stage;

  if (editing) {
    return (
      <Section title="안내 고치기">
        <GuideEditor
          stage={stage}
          onCancel={() => setEditing(false)}
          onSaved={(s) => {
            onSaved(s);
            setEditing(false);
          }}
        />
      </Section>
    );
  }

  const shown = GROUPS.filter(({ key }) => (isList(key) ? guide[key].length > 0 : guide[key].trim() !== ''));

  return (
    <Section
      title="안내"
      action={
        <button type="button" onClick={() => setEditing(true)} className={buttonClass('secondary')}>
          안내 고치기
        </button>
      }
    >
      <div className="divide-y divide-stone-100 rounded-xl bg-white ring-1 ring-stone-200">
        {shown.map(({ key, title }) => (
          <details key={key} className="group px-4">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-medium">
              {title}
              <span className="text-stone-400 group-open:rotate-180" aria-hidden>
                ▾
              </span>
            </summary>
            <div className="pb-4 text-sm leading-relaxed text-stone-700">
              {isList(key) ? (
                <ul className="list-disc space-y-1.5 pl-5">
                  {guide[key].map((line, i) => (
                    <li key={i} className="break-words">
                      {line}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="break-words whitespace-pre-line">{guide[key]}</p>
              )}
            </div>
          </details>
        ))}
      </div>
      <div className="space-y-1.5 text-xs text-stone-500">
        {guide.sources.length > 0 && (
          <>
            <p>출처</p>
            <ul className="space-y-1.5">
              {guide.sources.map((s, i) => (
                <li key={i} className="break-words">
                  <SafeLink href={s.url}>{s.title}</SafeLink>
                </li>
              ))}
            </ul>
          </>
        )}
        <p>작성일 {guide.writtenAt}</p>
      </div>
    </Section>
  );
}

const toLines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');

// 묶음마다 글 상자 하나. 목록 묶음은 한 줄이 한 항목이다. 출처와 작성일은 그대로 둔다.
function GuideEditor({
  stage,
  onCancel,
  onSaved,
}: {
  stage: StageView;
  onCancel: () => void;
  onSaved: (s: StageView) => void;
}) {
  const { guide } = stage;
  const [draft, setDraft] = useState<Record<GroupKey, string>>(() => ({
    decide: guide.decide.join('\n'),
    lookInto: guide.lookInto.join('\n'),
    costRange: guide.costRange,
    cautions: guide.cautions.join('\n'),
    questions: guide.questions.join('\n'),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const next: Guide = {
      ...guide,
      decide: toLines(draft.decide),
      lookInto: toLines(draft.lookInto),
      costRange: draft.costRange.trim(),
      cautions: toLines(draft.cautions),
      questions: toLines(draft.questions),
    };
    setBusy(true);
    setError(null);
    try {
      onSaved(await endpoints.putGuide(stage.key, next));
    } catch (e) {
      setError(e instanceof ApiError && e.status === 400 ? '글이 너무 깁니다. 줄이거나 나눠 주세요' : SAVE_FAILED);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {GROUPS.map(({ key, title }) => (
        <label key={key} className="block space-y-1.5">
          <span className="text-sm font-medium text-stone-700">{title}</span>
          {isList(key) && <span className="ml-1.5 text-xs text-stone-400">한 줄에 하나씩</span>}
          <textarea
            value={draft[key]}
            onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
            rows={key === 'costRange' ? 3 : 5}
            className={inputClass}
          />
        </label>
      ))}
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={busy} className={buttonClass('primary')}>
          {busy ? '저장 중...' : '저장'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={buttonClass('secondary')}>
          취소
        </button>
      </div>
    </div>
  );
}
