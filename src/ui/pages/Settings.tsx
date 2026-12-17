import { useState, type FormEvent, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { formatManwon } from '../../shared/money.ts';
import type { WeddingInfo, WeddingView } from '../../shared/stages.ts';
import { compareMonth } from '../../shared/time.ts';
import { endpoints } from '@/ui/api';
import { useAuth } from '@/ui/auth';
import { useLoad } from '@/ui/useLoad';
import { manwonText, okKrw, parseManwon } from '@/ui/view/quoteText';
import { buttonClass, EditedBy, ErrorText, inputClass, LoadFailed, Loading, SAVE_FAILED } from './parts';
import RegionPicker from './RegionPicker';

type Form = {
  mode: 'range' | 'date';
  periodStart: string;
  periodEnd: string;
  confirmedDate: string;
  regions: string[];
  guestCount: string;
  budgetManwon: string; // 만 원 단위로 받는다
  tasteMemo: string;
};

function toForm(w: WeddingView): Form {
  return {
    mode: w.confirmedDate ? 'date' : 'range',
    periodStart: w.periodStart ?? '',
    periodEnd: w.periodEnd ?? '',
    confirmedDate: w.confirmedDate ?? '',
    regions: w.regions,
    guestCount: w.guestCount === null ? '' : String(w.guestCount),
    budgetManwon: manwonText(w.totalBudgetKrw),
    tasteMemo: w.tasteMemo,
  };
}

// 화면 값 → PUT /api/wedding 본문(전체 교체). 맞지 않는 값이면 이유를 글로 돌려준다.
function toInfo(f: Form): WeddingInfo | string {
  const range = f.mode === 'range';
  const periodStart = range && f.periodStart ? f.periodStart : null;
  const periodEnd = range && f.periodEnd ? f.periodEnd : null;
  if (periodEnd && (!periodStart || compareMonth(periodStart, periodEnd) > 0)) {
    return '끝 월은 시작 월과 같거나 뒤여야 합니다';
  }

  const guests = f.guestCount.trim();
  const guestCount = guests === '' ? null : Number(guests);
  if (guestCount !== null && !(Number.isInteger(guestCount) && guestCount >= 1 && guestCount <= 2000)) {
    return '하객 수는 1~2000 사이의 정수로 넣어 주세요';
  }

  const totalBudgetKrw = parseManwon(f.budgetManwon);
  if (totalBudgetKrw !== null && !okKrw(totalBudgetKrw)) return '전체 예산은 0 이상 1,000억 이하의 숫자(만 원)로 넣어 주세요';

  return {
    periodStart,
    periodEnd,
    confirmedDate: !range && f.confirmedDate ? f.confirmedDate : null,
    regions: f.regions,
    guestCount,
    totalBudgetKrw,
    tasteMemo: f.tasteMemo,
  };
}

export default function Settings() {
  const { data, setData, failed, reload } = useLoad(endpoints.wedding);
  const { logout } = useAuth();

  return (
    <div className="space-y-8">
      <h1 className="text-xl font-semibold">설정</h1>
      {failed && <LoadFailed onRetry={reload} />}
      {!failed && !data && <Loading />}
      {data && <WeddingForm wedding={data} onSaved={setData} />}
      <button type="button" onClick={logout} className={clsx(buttonClass('secondary'), 'w-full')}>
        로그아웃
      </button>
    </div>
  );
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-stone-700">{label}</p>
      {children}
      {hint && <p className="text-xs text-stone-500">{hint}</p>}
    </div>
  );
}

function WeddingForm({ wedding, onSaved }: { wedding: WeddingView; onSaved: (w: WeddingView) => void }) {
  const [form, setForm] = useState(() => toForm(wedding));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const set = <K extends keyof Form>(key: K, v: Form[K]) => {
    setForm((f) => ({ ...f, [key]: v }));
    setMessage(null);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const info = toInfo(form);
    if (typeof info === 'string') {
      setMessage({ ok: false, text: info });
      return;
    }
    setBusy(true);
    try {
      onSaved(await endpoints.putWedding(info));
      setMessage({ ok: true, text: '저장했습니다' });
    } catch {
      setMessage({ ok: false, text: SAVE_FAILED });
    } finally {
      setBusy(false);
    }
  }

  const budget = parseManwon(form.budgetManwon);
  const budgetHint = budget === null ? '비워 둘 수 있습니다' : Number.isNaN(budget) ? undefined : formatManwon(budget);

  return (
    <form onSubmit={submit} className="space-y-6">
      <p className="text-xs text-stone-500">
        마지막 저장: <EditedBy by={wedding.updatedBy} at={wedding.updatedAt} />
      </p>

      <Field label="희망 시기">
        <div role="radiogroup" aria-label="희망 시기 방식" className="grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-1">
          {(
            [
              ['range', '아직 범위로'],
              ['date', '날짜 확정'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={form.mode === mode}
              onClick={() => set('mode', mode)}
              className={clsx(
                'min-h-11 rounded-md text-sm',
                form.mode === mode ? 'bg-white font-semibold text-teal-800 shadow-sm' : 'text-stone-600',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {form.mode === 'range' ? (
          <div className="flex items-center gap-2">
            <input
              type="month"
              aria-label="시작 월"
              value={form.periodStart}
              onChange={(e) => set('periodStart', e.target.value)}
              className={clsx(inputClass, 'min-w-0 flex-1')}
            />
            <span className="text-stone-400">~</span>
            <input
              type="month"
              aria-label="끝 월"
              value={form.periodEnd}
              onChange={(e) => set('periodEnd', e.target.value)}
              className={clsx(inputClass, 'min-w-0 flex-1')}
            />
          </div>
        ) : (
          <input
            type="date"
            aria-label="예식일"
            value={form.confirmedDate}
            onChange={(e) => set('confirmedDate', e.target.value)}
            className={inputClass}
          />
        )}
      </Field>

      <Field label="지역">
        <RegionPicker value={form.regions} onChange={(v) => set('regions', v)} />
      </Field>

      <Field label="예상 하객 수">
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={2000}
          value={form.guestCount}
          onChange={(e) => set('guestCount', e.target.value)}
          aria-label="예상 하객 수"
          className={inputClass}
        />
      </Field>

      <Field label="전체 예산 (만 원)" hint={budgetHint}>
        <input
          inputMode="decimal"
          value={form.budgetManwon}
          onChange={(e) => set('budgetManwon', e.target.value)}
          aria-label="전체 예산 (만 원)"
          className={inputClass}
        />
      </Field>

      <Field label="취향 메모" hint="메모는 조사에 쓰이지 않습니다">
        <textarea
          value={form.tasteMemo}
          onChange={(e) => set('tasteMemo', e.target.value)}
          maxLength={5000}
          rows={4}
          aria-label="취향 메모"
          className={inputClass}
        />
      </Field>

      {message &&
        (message.ok ? <p className="text-sm text-teal-800">{message.text}</p> : <ErrorText>{message.text}</ErrorText>)}
      <button type="submit" disabled={busy} className={clsx(buttonClass('primary'), 'w-full')}>
        {busy ? '저장 중...' : '저장'}
      </button>
    </form>
  );
}
