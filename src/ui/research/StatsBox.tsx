// 평균 비교 칸. 예식장 단독 통계, 스드메 등이 함께 든 통계, 그 밖의 통계를 따로 보여 준다.
// 후보가 평균보다 높다·낮다는 표시는 넣지 않는다(설계서 §6.3 "평균 비교 칸").
import type { Stat } from '../../shared/research/schema.ts';
import { statsText } from '@/ui/view/researchText';
import { LinkOrText } from './CandidateCard';

export default function StatsBox({ stats }: { stats: Stat[] }) {
  const { venueOnly, reference, other } = statsText(stats);
  const sources = [...new Set(stats.map((s) => s.sourceUrl))];
  return (
    <dl className="space-y-2 rounded-xl bg-white px-4 py-3 text-sm ring-1 ring-stone-200">
      <div>
        <dt className="text-xs font-semibold text-stone-500">예식장만의 평균</dt>
        <dd className="break-words">{venueOnly}</dd>
      </div>
      {reference.length > 0 && (
        <div>
          <dt className="text-xs font-semibold text-stone-500">참고: 예식장+스드메</dt>
          {reference.map((r, i) => (
            <dd key={i} className="break-words text-stone-600">
              {r}
            </dd>
          ))}
        </div>
      )}
      {other.length > 0 && (
        <div>
          <dt className="text-xs font-semibold text-stone-500">참고: 그 밖의 통계</dt>
          {other.map((r, i) => (
            <dd key={i} className="break-words text-stone-600">
              {r}
            </dd>
          ))}
        </div>
      )}
      {sources.length > 0 && (
        <div className="text-xs text-stone-500">
          <dt className="sr-only">통계 출처</dt>
          {sources.map((s, i) => (
            <dd key={i}>
              출처 <LinkOrText value={s} />
            </dd>
          ))}
        </div>
      )}
    </dl>
  );
}
