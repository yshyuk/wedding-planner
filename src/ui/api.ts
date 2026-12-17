// 얇은 fetch 래퍼. 모든 API 는 /api/* 로 호출된다.
import type { HomeView, Todo, TodoAssignee } from '../shared/nowTasks.ts';
import type { OptionCode } from '../shared/research/options.ts';
import type { Guide, StageKey, StageStatus, StageView, WeddingInfo, WeddingView } from '../shared/stages.ts';
import type { Payment, Quote } from '../shared/budget.ts';
import type { Interest, MarkBody, VenueResearchView } from '@/ui/view/researchTypes';
import type { BudgetView, PaymentBody, PaymentChange, QuoteBody } from '@/ui/view/quoteTypes';

// 401(세션 만료) 수신 시 발행 → AuthGate 가 로그인 화면으로 전환
export const AUTH_EXPIRED_EVENT = 'auth:expired';

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown; // 오류 응답의 JSON(없거나 JSON 이 아니면 null)

  constructor(status: number, message: string, body: unknown = null) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

// 오류 응답의 { error: '...' } 값
export function apiErrorCode(e: unknown): string | null {
  if (!(e instanceof ApiError) || typeof e.body !== 'object' || e.body === null) return null;
  const code = (e.body as { error?: unknown }).error;
  return typeof code === 'string' ? code : null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    cache: 'no-store',
    ...init,
  });
  if (res.status === 401) {
    window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
  }
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null);
    throw new ApiError(res.status, `API ${init?.method ?? 'GET'} ${path} failed: ${res.status}`, body);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};

// 화면이 쓰는 엔드포인트. 응답 모양은 src/worker/routes/* 와 같다.

// 홈은 /api/home 의 단계 안내(guide)에 기대지 않는다(나중에 응답에서 빠질 수 있다)
export type HomeStage = Omit<HomeView['stages'][number], 'guide'>;
export type HomeData = Omit<HomeView, 'stages'> & { stages: HomeStage[] };

export type TodoChange = Partial<{
  text: string;
  done: boolean;
  assignee: TodoAssignee | null;
  memo: string;
  dueMonthsBefore: number | null;
}>;

export const endpoints = {
  home: () => api.get<HomeData>('/home'),
  stages: () => api.get<StageView[]>('/stages'),
  setStageStatus: (key: StageKey, status: StageStatus) => api.patch<StageView>(`/stages/${key}`, { status }),
  putGuide: (key: StageKey, guide: Guide) => api.put<StageView>(`/stages/${key}/guide`, guide),
  stageTodos: (key: StageKey) => api.get<Todo[]>(`/stages/${key}/todos`),
  addTodo: (key: StageKey, text: string) => api.post<Todo>(`/stages/${key}/todos`, { text }),
  changeTodo: (id: string, change: TodoChange) => api.patch<Todo>(`/todos/${encodeURIComponent(id)}`, change),
  deleteTodo: (id: string) => api.del<void>(`/todos/${encodeURIComponent(id)}`),
  wedding: () => api.get<WeddingView>('/wedding'),
  putWedding: (info: WeddingInfo) => api.put<WeddingView>('/wedding', info),
  venueResearch: () => api.get<VenueResearchView>('/research/venue'),
  requestVenueResearch: (options: OptionCode[], memo: string) => api.post<{ id: string }>('/research/venue', { options, memo }),
  retryResearch: (requestId: string) => api.post<{ ok: true }>(`/research/requests/${encodeURIComponent(requestId)}/retry`, {}),
  setInterest: (candidateId: string, interest: Interest) => api.patch<unknown>(`/candidates/${encodeURIComponent(candidateId)}`, { interest }),
  markPrice: (candidateId: string, body: MarkBody) => api.post<unknown>(`/candidates/${encodeURIComponent(candidateId)}/marks`, body),
  budget: () => api.get<BudgetView>('/budget'),
  setStageBudget: (key: StageKey, budgetKrw: number | null) => api.patch<StageView>(`/stages/${key}`, { budgetKrw }),
  suggestBudget: () => api.post<StageView[]>('/stages/suggest-budget', {}),
  stageQuotes: (key: StageKey) => api.get<{ quotes: Quote[] }>(`/stages/${key}/quotes`),
  createQuote: (key: StageKey, body: QuoteBody & { candidateId: string | null }) => api.post<Quote>(`/stages/${key}/quotes`, body),
  changeQuote: (id: string, body: QuoteBody) => api.patch<Quote>(`/quotes/${encodeURIComponent(id)}`, body),
  deleteQuote: (id: string) => api.del<void>(`/quotes/${encodeURIComponent(id)}`),
  addPayment: (quoteId: string, body: PaymentBody) => api.post<Payment>(`/quotes/${encodeURIComponent(quoteId)}/payments`, body),
  changePayment: (id: string, change: PaymentChange) => api.patch<Payment>(`/payments/${encodeURIComponent(id)}`, change),
  deletePayment: (id: string) => api.del<void>(`/payments/${encodeURIComponent(id)}`),
};
