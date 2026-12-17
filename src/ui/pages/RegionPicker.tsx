import { useState } from 'react';
import { X } from 'lucide-react';
import { clsx } from 'clsx';
import { REGIONS, regionLabel } from '../../shared/regions.ts';
import { buttonClass, inputClass } from './parts';

const PROVINCES = REGIONS.filter((r) => r.parent === null);
const ORDER = new Map(REGIONS.map((r, i) => [r.code, i]));
const sortCodes = (codes: string[]) => [...codes].sort((a, b) => (ORDER.get(a) ?? 0) - (ORDER.get(b) ?? 0));

// 지역은 목록에서만 고른다. 시·도를 먼저 고르고, 구 목록이 있는 시·도(서울)는 구를 여러 개 고른다.
// 구 목록이 없는 시·도는 시·도 코드 자체를 고른다.
export default function RegionPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [province, setProvince] = useState(() => {
    const first = value[0];
    return first ? (REGIONS.find((r) => r.code === first)?.parent ?? first) : '';
  });
  const districts = REGIONS.filter((r) => r.parent === province);
  const selected = new Set(value);

  const toggle = (code: string) =>
    onChange(selected.has(code) ? value.filter((c) => c !== code) : sortCodes([...value, code]));

  return (
    <div className="space-y-3">
      <select
        value={province}
        onChange={(e) => setProvince(e.target.value)}
        aria-label="시·도"
        className={inputClass}
      >
        <option value="">시·도 고르기</option>
        {PROVINCES.map((p) => (
          <option key={p.code} value={p.code}>
            {p.label}
          </option>
        ))}
      </select>

      {districts.length > 0 && (
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="구">
          {districts.map((d) => {
            const on = selected.has(d.code);
            return (
              <button
                key={d.code}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(d.code)}
                className={clsx(
                  'min-h-11 rounded-lg text-sm ring-1',
                  on ? 'bg-teal-700 font-medium text-white ring-teal-700' : 'bg-white text-stone-700 ring-stone-300',
                )}
              >
                {d.label.split(' ').at(-1)}
              </button>
            );
          })}
        </div>
      )}

      {province !== '' && districts.length === 0 && (
        <button
          type="button"
          aria-pressed={selected.has(province)}
          onClick={() => toggle(province)}
          className={buttonClass(selected.has(province) ? 'primary' : 'secondary')}
        >
          {selected.has(province) ? `${regionLabel(province)} 고름` : `${regionLabel(province)} 고르기`}
        </button>
      )}

      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="고른 지역">
          {value.map((code) => (
            <li key={code}>
              <button
                type="button"
                onClick={() => toggle(code)}
                aria-label={`${regionLabel(code)} 빼기`}
                className="inline-flex min-h-11 items-center gap-1 rounded-full bg-teal-50 pr-2 pl-3 text-sm text-teal-900 ring-1 ring-teal-200"
              >
                {regionLabel(code)}
                <X size={16} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
