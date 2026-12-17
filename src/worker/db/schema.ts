import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

// 로그인 실패 기록. IP 별로 최근 15분 안의 건수를 세어 막는다.
// 시도는 대조 전에 먼저 한 행으로 들어가고, 막히거나 성공하면 그 행만 지운다(routes/auth.ts).
export const loginFailures = sqliteTable(
  'login_failures',
  {
    ip: text('ip').notNull(),
    at: integer('at').notNull(), // epoch ms
  },
  (t) => [index('login_failures_ip_at_idx').on(t.ip, t.at)],
);

// 변경 이력: 누가·언제·무엇을·바꾸기 전 값
export const changeLog = sqliteTable(
  'change_log',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    entity: text('entity').notNull(),
    entityId: text('entity_id').notNull(),
    action: text('action', { enum: ['create', 'update', 'delete'] }).notNull(),
    userId: text('user_id', { enum: ['u1', 'u2'] }).notNull(),
    at: integer('at').notNull(), // epoch ms
    beforeJson: text('before_json'), // create 는 null
  },
  (t) => [index('change_log_entity_idx').on(t.entity, t.entityId)],
);

// 우리 결혼 정보. 항상 id = 1 인 한 행(ensureSeed 가 만든다).
export const wedding = sqliteTable('wedding', {
  id: integer('id').primaryKey(),
  periodStart: text('period_start'), // 'YYYY-MM'
  periodEnd: text('period_end'), // 'YYYY-MM'
  confirmedDate: text('confirmed_date'), // 'YYYY-MM-DD'
  regionsJson: text('regions_json').notNull().default('[]'), // 지역 코드 배열
  guestCount: integer('guest_count'),
  totalBudgetKrw: integer('total_budget_krw'),
  tasteMemo: text('taste_memo').notNull().default(''), // 조사에 보내지 않는다
  updatedBy: text('updated_by', { enum: ['u1', 'u2'] }), // 아직 아무도 고치지 않았으면 null
  updatedAt: integer('updated_at').notNull(), // epoch ms
});

// 준비 단계. key 는 src/shared/stages.ts 의 StageKey.
export const stages = sqliteTable('stages', {
  key: text('key').primaryKey(),
  status: text('status', { enum: ['not_started', 'in_progress', 'done'] })
    .notNull()
    .default('not_started'),
  budgetKrw: integer('budget_krw'),
  guideJson: text('guide_json'), // 안내 내용(Task 4 에서 채운다)
  updatedBy: text('updated_by', { enum: ['u1', 'u2'] }),
  updatedAt: integer('updated_at').notNull(), // epoch ms
});

// 단계별 할 일(체크리스트). stage_key 는 src/shared/stages.ts 의 StageKey.
export const todos = sqliteTable(
  'todos',
  {
    id: text('id').primaryKey(), // crypto.randomUUID()
    stageKey: text('stage_key').notNull(),
    text: text('text').notNull(),
    dueMonthsBefore: integer('due_months_before'), // 기준 월 몇 개월 전까지. null 이면 시기 없음
    done: integer('done', { mode: 'boolean' }).notNull().default(false),
    assignee: text('assignee', { enum: ['u1', 'u2', 'both'] }),
    memo: text('memo').notNull().default(''),
    sort: integer('sort').notNull(), // 단계 안 순서(작을수록 앞)
    updatedBy: text('updated_by', { enum: ['u1', 'u2'] }),
    updatedAt: integer('updated_at').notNull(), // epoch ms
  },
  (t) => [index('todos_stage_sort_idx').on(t.stageKey, t.sort)],
);

// 조사 요청. "다시 요청"은 같은 행을 queued 로 되돌린다. 끊김(interrupted)은 저장하지 않고
// 조회할 때 현재 시도의 만료 시각으로 판정한다(research/attempts.ts 의 viewStatus).
// memo 는 두 사람이 읽는 글이라 조사 프로그램에 내주지 않는다. input_json 에는 ResearchInput 의 일곱 키만 있다.
export const researchRequests = sqliteTable(
  'research_requests',
  {
    id: text('id').primaryKey(), // crypto.randomUUID()
    stage: text('stage').notNull(), // 지금은 'venue' 뿐
    inputJson: text('input_json').notNull(), // ResearchInput
    memo: text('memo').notNull().default(''),
    status: text('status', { enum: ['queued', 'running', 'done', 'failed'] }).notNull(),
    currentAttemptId: text('current_attempt_id'),
    autoAttempts: integer('auto_attempts').notNull().default(0),
    failReason: text('fail_reason'), // FailReason
    failDetail: text('fail_detail').notNull().default(''),
    requestedBy: text('requested_by', { enum: ['u1', 'u2'] }).notNull(),
    requestedAt: integer('requested_at').notNull(), // epoch ms
    updatedAt: integer('updated_at').notNull(), // epoch ms
  },
  (t) => [
    // 단계마다 진행 중(대기·조사 중, 끊긴 것 포함) 요청은 하나. 두 사람이 동시에 눌러도 하나만 들어간다.
    uniqueIndex('research_requests_one_active_idx')
      .on(t.stage)
      .where(sql`status IN ('queued','running')`),
    index('research_requests_stage_requested_idx').on(t.stage, t.requestedAt),
  ],
);

// 조사 프로그램이 요청을 가져갈 때마다 하나. 만료(expires_at) 뒤에 온 결과는 받지 않는다.
export const researchAttempts = sqliteTable(
  'research_attempts',
  {
    id: text('id').primaryKey(), // crypto.randomUUID()
    requestId: text('request_id').notNull(),
    startedAt: integer('started_at').notNull(), // epoch ms
    expiresAt: integer('expires_at').notNull(), // epoch ms
    endedAt: integer('ended_at'),
    outcome: text('outcome', { enum: ['done', 'failed', 'invalid_format', 'expired', 'late_discarded'] }), // null = 끝나지 않음
    failReason: text('fail_reason'), // FailReason
    model: text('model'),
  },
  (t) => [index('research_attempts_request_idx').on(t.requestId)],
);

// 조사 담당 컴퓨터가 마지막으로 요청을 물은 시각. 항상 id = 1 인 한 행.
export const researcherState = sqliteTable('researcher_state', {
  id: integer('id').primaryKey(),
  lastSeenAt: integer('last_seen_at').notNull(), // epoch ms
});

// 조사 결과. 받은 결과마다 한 행이고, raw_json 에 조사 프로그램이 올린 결과를 그대로 남긴다.
// 요청이 done 으로 바뀌는 것과 같은 batch 에서만 들어간다(research/attempts.ts 의 completeAttempt).
export const researchResults = sqliteTable(
  'research_results',
  {
    id: text('id').primaryKey(), // crypto.randomUUID()
    stage: text('stage').notNull(), // 요청의 단계. 단계별 최근 결과를 요청 행 없이 찾는다
    requestId: text('request_id').notNull(),
    attemptId: text('attempt_id').notNull(),
    summary: text('summary').notNull(),
    statsJson: text('stats_json').notNull(), // Stat[]
    rawJson: text('raw_json').notNull(), // 받은 결과 원본
    createdAt: integer('created_at').notNull(), // epoch ms
  },
  (t) => [
    index('research_results_stage_created_idx').on(t.stage, t.createdAt),
    index('research_results_request_idx').on(t.requestId),
    uniqueIndex('research_results_attempt_idx').on(t.attemptId),
  ],
);

// 후보 업체. 같은 단계에서 이름을 맞춘 값(name_key)이 같으면 같은 업체로 보고 한 행을 갱신한다.
// 재조사는 data_json·last_result_id·last_researched_at 만 바꾼다. interest 와 price_marks 는 사용자 것이라 건드리지 않는다.
// updated_by·updated_at 은 사용자가 바꾼 때(관심 표시)만 바뀐다. 처음 들어올 때는 null·들어온 시각.
export const candidates = sqliteTable(
  'candidates',
  {
    id: text('id').primaryKey(), // crypto.randomUUID()
    stage: text('stage').notNull(), // 지금은 'venue' 뿐
    nameKey: text('name_key').notNull(), // research/ingest.ts 의 normalizeVenueName
    dataJson: text('data_json').notNull(), // 검사를 통과한 Candidate 그대로
    interest: text('interest', { enum: ['none', 'liked', 'excluded'] }).notNull().default('none'),
    lastResultId: text('last_result_id').notNull(),
    lastResearchedAt: integer('last_researched_at').notNull(), // epoch ms
    updatedBy: text('updated_by', { enum: ['u1', 'u2'] }),
    updatedAt: integer('updated_at').notNull(), // epoch ms
  },
  (t) => [uniqueIndex('candidates_stage_name_key_idx').on(t.stage, t.nameKey)],
);

// 사용자가 가격 항목에 남긴 확인 표시(src/shared/research/marks.ts 의 PriceMark). 지우거나 고치지 않고 쌓는다.
// 표시는 후보 한 곳에 속한다. 읽을 때는 항상 candidate_id 로 골라 그 후보에만 적용한다.
export const priceMarks = sqliteTable(
  'price_marks',
  {
    id: text('id').primaryKey(), // crypto.randomUUID()
    candidateId: text('candidate_id').notNull(),
    hallName: text('hall_name').notNull(), // slotOf() 의 hallName(업체 전체 항목은 '')
    kind: text('kind', { enum: ['rental', 'meal', 'decoration', 'other'] }).notNull(),
    season: text('season', { enum: ['peak', 'offpeak', 'any'] }).notNull(),
    condition: text('condition').notNull().default(''),
    // markLabelOf() 의 항목 이름. 0006 이전 표시는 '' 이고, '' 인 표시는 어떤 항목에도 맞지 않는다
    label: text('label').notNull().default(''),
    unit: text('unit', { enum: ['per_person', 'per_event', 'per_item'] }),
    amountKrw: integer('amount_krw'),
    amountMaxKrw: integer('amount_max_krw'),
    mark: text('mark', { enum: ['confirmed', 'needs_check'] }).notNull(),
    note: text('note').notNull().default(''),
    quoteId: text('quote_id'), // 견적 기록(quotes.id). 외래 키 대신 API 가 검사하고, 연결된 기록은 지우지 못하게 한다
    userId: text('user_id', { enum: ['u1', 'u2'] }).notNull(),
    createdAt: integer('created_at').notNull(), // epoch ms
  },
  (t) => [index('price_marks_candidate_idx').on(t.candidateId, t.createdAt)],
);

// 견적·계약 기록(src/shared/budget.ts 의 Quote). 모든 단계에서 쓴다. candidate_id 가 있으면 vendor_name 은
// 붙일 때의 후보 이름이다(후보 이름이 나중에 바뀌어도 그대로). 예산 숫자는 저장하지 않고 읽을 때 계산한다.
export const quotes = sqliteTable(
  'quotes',
  {
    id: text('id').primaryKey(), // crypto.randomUUID()
    stageKey: text('stage_key').notNull(),
    candidateId: text('candidate_id'),
    vendorName: text('vendor_name').notNull(),
    consultedAt: text('consulted_at'), // 'YYYY-MM-DD'
    itemsJson: text('items_json').notNull().default('[]'), // { label, amountKrw }[]
    totalKrw: integer('total_krw'), // 업체가 부른 합계(사용자가 적는 값). 예산 계산에 쓰지 않는다
    liked: text('liked').notNull().default(''),
    disliked: text('disliked').notNull().default(''),
    memo: text('memo').notNull().default(''),
    status: text('status', { enum: ['planned', 'quoted', 'contracted', 'rejected'] }).notNull(),
    contractDate: text('contract_date'), // 'YYYY-MM-DD'
    contractAmountKrw: integer('contract_amount_krw'),
    updatedBy: text('updated_by', { enum: ['u1', 'u2'] }).notNull(),
    updatedAt: integer('updated_at').notNull(), // epoch ms. 지급 줄을 바꿔도 갱신한다
  },
  (t) => [
    index('quotes_stage_idx').on(t.stageKey),
    // API 가 먼저 400 으로 막는다. 동시에 고쳐 합쳐진 결과가 규칙을 어기는 경우를 여기서 막는다.
    check('quotes_contract_complete', sql`${t.status} <> 'contracted' OR (${t.contractAmountKrw} IS NOT NULL AND ${t.contractDate} IS NOT NULL)`),
  ],
);

// 기록의 지급 일정 한 줄(src/shared/budget.ts 의 Payment). 기록을 지우면 같이 지운다.
export const payments = sqliteTable(
  'payments',
  {
    id: text('id').primaryKey(), // crypto.randomUUID()
    quoteId: text('quote_id').notNull(),
    kind: text('kind', { enum: ['deposit', 'interim', 'balance', 'other'] }).notNull(),
    plannedKrw: integer('planned_krw').notNull(),
    plannedDate: text('planned_date'), // 'YYYY-MM-DD'
    paidKrw: integer('paid_krw'),
    paidDate: text('paid_date'), // 'YYYY-MM-DD'. 금액 없이 날짜만 있으면 계획
    createdAt: integer('created_at').notNull(), // epoch ms. 같은 예정일 안의 순서
  },
  (t) => [
    index('payments_quote_idx').on(t.quoteId),
    check('payments_paid_has_date', sql`${t.paidKrw} IS NULL OR ${t.paidDate} IS NOT NULL`),
  ],
);
