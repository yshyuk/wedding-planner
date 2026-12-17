// 견적 기록·예산 API 의 요청·응답 모양. src/worker/routes/{quotes,budget}.ts 와 같다.
// 화면 쪽 tsconfig 는 worker 코드를 읽지 않으므로 여기 다시 적는다(값은 shared 의 타입으로).
import type { Payment, PaymentKind, Quote, QuoteStatus, StageBudget } from '../../shared/budget.ts';
import type { StageKey } from '../../shared/stages.ts';

// GET /api/budget
export type BudgetView = {
  totalBudgetKrw: number | null;
  stages: ({ key: StageKey; label: string } & StageBudget)[];
  total: StageBudget;
};

// POST /api/stages/:key/quotes (candidateId 는 만들 때만), PATCH /api/quotes/:id (부분)
export type QuoteBody = {
  vendorName?: string;
  consultedAt: string | null;
  items: Quote['items'];
  totalKrw: number | null;
  liked: string;
  disliked: string;
  memo: string;
  status: QuoteStatus;
  contractDate?: string | null;
  contractAmountKrw?: number | null;
};

export type PaymentBody = { kind: PaymentKind; plannedKrw: number; plannedDate: string | null };
export type PaymentChange = Partial<Pick<Payment, 'paidKrw' | 'paidDate' | 'plannedKrw' | 'plannedDate' | 'kind'>>;
