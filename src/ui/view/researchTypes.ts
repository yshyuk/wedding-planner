// GET /api/research/venue 와 후보 API 의 응답 모양. src/worker/routes/{research,candidates}.ts, src/worker/research/attempts.ts 와 같다.
// 화면 쪽 tsconfig 는 worker 코드를 읽지 않으므로 여기 다시 적는다(값은 shared 의 타입으로).
import type { EffectiveItem, PriceMark } from '../../shared/research/marks.ts';
import type { OptionCode } from '../../shared/research/options.ts';
import type { CandidatePricing } from '../../shared/research/pricing.ts';
import type { FailReason, Grade, Hall, ResearchInput, Stat } from '../../shared/research/schema.ts';
import type { UserId } from '../../shared/types.ts';

export type ViewStatus = 'queued' | 'running' | 'done' | 'failed' | 'interrupted';

export type RequestView = {
  id: string;
  status: ViewStatus;
  failReason: FailReason | null;
  failDetail: string;
  input: ResearchInput;
  memo: string;
  requestedBy: UserId;
  requestedAt: number;
  researcherLastSeenAt: number | null;
  researcherStale: boolean;
};

export type Interest = 'none' | 'liked' | 'excluded';

export type CandidateView = {
  id: string;
  name: string;
  area: string;
  basics: string;
  halls: Hall[];
  items: EffectiveItem[];
  pricing: CandidatePricing;
  sources: string[];
  questions: string[];
  interest: Interest;
  lastResearchedAt: number;
  reviewSearchUrl: string;
  marks: PriceMark[];
  lastResultId: string;
};

export type LatestResult = {
  resultId: string; // 후보의 lastResultId 와 다르면 그 후보는 이번 조사에 없던 곳
  summary: string;
  stats: Stat[];
  unreachableSources: string[];
  notVerified: string[];
  researchedAt: number;
  gradeCounts: Record<Grade, number>;
};

export type VenueResearchView = {
  options: { code: OptionCode; label: string }[];
  request: RequestView | null;
  latest: LatestResult | null;
  guestCount: number | null;
  candidates: CandidateView[];
};

// POST /api/research/venue 가 400 wedding_info_missing 으로 알려 주는 빠진 조건
export type MissingCondition = 'regions' | 'guestCount' | 'period';

// POST /api/candidates/:id/marks 본문. 금액은 화면이 보던 그대로, resultId 는 후보의 lastResultId.
export type MarkBody = {
  itemKey: string;
  amountKrw: number | null;
  amountMaxKrw: number | null;
  mark: PriceMark['mark'];
  note: string;
  quoteId: string | null;
  resultId: string;
};
