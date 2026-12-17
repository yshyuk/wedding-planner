// 한 단계(또는 합계)의 다섯 숫자: 배분 · 계약 · 가용 · 지급 · 미지급. 값은 API 가 계산한 것을 budgetCells 로 글로만 바꾼다.
// 390px 에서 넓은 표 대신 이름 붙은 칸 3열로 쌓는다.
import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import type { StageBudget } from '../../shared/budget.ts';
import { budgetCells } from '@/ui/view/quoteText';

export const BUDGET_STALE_TEXT = '다시 불러와야 합니다';

export default function BudgetFigures({ row, allocatedSlot }: { row: StageBudget; allocatedSlot?: ReactNode }) {
  const c = budgetCells(row);
  const cells: [string, ReactNode, string?][] = [
    ['배분', allocatedSlot ?? c.allocated],
    ['계약', c.contracted],
    ['가용', c.available, c.over && c.note === null ? 'text-red-700' : undefined],
    ['지급', c.paid],
    ['미지급', c.unpaid],
  ];
  if (c.overpaid) cells.push(['초과 지급', c.overpaid, 'text-amber-800']);
  return (
    <div className="space-y-1">
      <dl className="grid grid-cols-3 gap-x-3 gap-y-2">
        {cells.map(([label, value, tone]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-stone-500">{label}</dt>
            <dd className={clsx('text-sm font-medium break-words', tone)}>{value}</dd>
          </div>
        ))}
      </dl>
      {c.note && <p className="text-xs text-red-700">{c.note}</p>}
    </div>
  );
}
