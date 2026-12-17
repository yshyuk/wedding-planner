// 견적·계약 기록과 지급 일정 API(설계서 §6.4). 예산 숫자는 저장하지 않는다(routes/budget.ts 가 매번 계산).
// /api 아래에 붙는다: /stages/:key/quotes, /quotes/:id, /quotes/:id/payments, /payments/:id
import { Hono } from 'hono';
import { and, asc, eq, exists, inArray, notExists, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { MAX_KRW } from '../../shared/money.ts';
import { PAYMENT_KINDS, QUOTE_STATUSES, type Payment, type Quote } from '../../shared/budget.ts';
import { isStageKey } from '../../shared/stages.ts';
import { isValidDate } from '../../shared/time.ts';
import { changeLogInsert, changeLogInsertWhere } from '../audit';
import { nowMs } from '../clock';
import { getDb, type DB } from '../db/client';
import { candidates, payments, priceMarks, quotes } from '../db/schema';
import type { AppEnv } from '../types';
import { readCandidate } from './candidates';

const app = new Hono<AppEnv>();

export { MAX_KRW };

type QuoteRow = typeof quotes.$inferSelect;
type PaymentRow = typeof payments.$inferSelect;
type QuoteFields = Omit<Quote, 'payments'>;

export function toPayment(row: PaymentRow): Payment {
  const { createdAt: _createdAt, ...payment } = row;
  return payment;
}

// 목록에 없는 단계의 행은 null(보이지 않는다)
function toQuoteFields(row: QuoteRow): QuoteFields | null {
  const { stageKey, itemsJson, ...rest } = row;
  if (!isStageKey(stageKey)) return null;
  return { ...rest, stageKey, items: JSON.parse(itemsJson) as Quote['items'] };
}

function toQuote(row: QuoteRow, ps: Payment[]): Quote | null {
  const fields = toQuoteFields(row);
  return fields && { ...fields, payments: ps };
}

// 지급 줄: 예정일 순(없으면 뒤), 같으면 넣은 순서. 실행하지 않은 문장이라 다른 읽기와 한 db.batch 에 넣을 수 있다.
export function paymentsQuery(db: DB, quoteIds: SQL) {
  return db
    .select()
    .from(payments)
    .where(inArray(payments.quoteId, quoteIds))
    .orderBy(sql`${payments.plannedDate} is null`, asc(payments.plannedDate), asc(payments.createdAt), asc(sql`rowid`));
}

export async function paymentsOf(db: DB, quoteIds: SQL): Promise<Map<string, Payment[]>> {
  return groupPayments(await paymentsQuery(db, quoteIds));
}

export function groupPayments(rows: readonly PaymentRow[]): Map<string, Payment[]> {
  const by = new Map<string, Payment[]>();
  for (const r of rows) {
    const list = by.get(r.quoteId) ?? [];
    list.push(toPayment(r));
    by.set(r.quoteId, list);
  }
  return by;
}

// 계약 먼저, 상담일 최근 먼저(없으면 뒤), 고친 시각 최근 먼저, id(항상 같은 순서)
function compareQuotes(a: Quote, b: Quote): number {
  const c = Number(b.status === 'contracted') - Number(a.status === 'contracted');
  if (c !== 0) return c;
  if (a.consultedAt !== b.consultedAt) {
    if (a.consultedAt === null) return 1;
    if (b.consultedAt === null) return -1;
    return a.consultedAt < b.consultedAt ? 1 : -1;
  }
  if (a.updatedAt !== b.updatedAt) return b.updatedAt - a.updatedAt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

async function loadQuote(db: DB, id: string): Promise<Quote | null> {
  const [row] = await db.select().from(quotes).where(eq(quotes.id, id));
  if (!row) return null;
  const ps = await paymentsOf(db, sql`(${id})`);
  return toQuote(row, ps.get(id) ?? []);
}

// 지급 줄을 바꿀 때 그 기록의 고친 사람·시각도 바꾼다(지급 줄이 아직 있을 때만)
function touchQuoteOfPayment(db: DB, paymentId: string, user: QuoteRow['updatedBy'], now: number) {
  return db
    .update(quotes)
    .set({ updatedBy: user, updatedAt: now })
    .where(inArray(quotes.id, db.select({ id: payments.quoteId }).from(payments).where(eq(payments.id, paymentId))));
}

const krw = z.number().int().min(0).max(MAX_KRW);
const date = z.string().refine(isValidDate, 'YYYY-MM-DD');
const longText = z.string().max(2000);
const vendorName = z.string().trim().min(1).max(100);

const quoteFields = {
  consultedAt: date.nullable(),
  items: z.array(z.strictObject({ label: z.string().trim().min(1).max(100), amountKrw: krw })).max(50),
  totalKrw: krw.nullable(),
  liked: longText,
  disliked: longText,
  memo: longText,
  status: z.enum(QUOTE_STATUSES),
  contractDate: date.nullable(),
  contractAmountKrw: krw.nullable(),
};

const quoteCreate = z.strictObject({
  candidateId: z.string().min(1).max(100).nullable().optional(),
  vendorName: vendorName.optional(),
  consultedAt: quoteFields.consultedAt.default(null),
  items: quoteFields.items.default([]),
  totalKrw: quoteFields.totalKrw.default(null),
  liked: longText.default(''),
  disliked: longText.default(''),
  memo: longText.default(''),
  status: quoteFields.status.default('planned'),
  contractDate: quoteFields.contractDate.default(null),
  contractAmountKrw: quoteFields.contractAmountKrw.default(null),
});

const quotePatch = z
  .strictObject({ vendorName, ...quoteFields })
  .partial()
  .refine((p) => Object.values(p).some((v) => v !== undefined), 'nothing to change');

const paymentFields = {
  kind: z.enum(PAYMENT_KINDS),
  plannedKrw: krw,
  plannedDate: date.nullable(),
  paidKrw: krw.nullable(),
  paidDate: date.nullable(),
};

const paymentCreate = z.strictObject({
  ...paymentFields,
  plannedDate: paymentFields.plannedDate.default(null),
  paidKrw: paymentFields.paidKrw.default(null),
  paidDate: paymentFields.paidDate.default(null),
});

const paymentPatch = z
  .strictObject(paymentFields)
  .partial()
  .refine((p) => Object.values(p).some((v) => v !== undefined), 'nothing to change');

type Issue = { path: string[]; message: string };

// 계약 상태에는 계약 금액과 계약일이 있어야 한다(고칠 때는 합친 결과로 본다)
function contractIssues(q: Pick<Quote, 'status' | 'contractAmountKrw' | 'contractDate'>): Issue[] {
  if (q.status !== 'contracted') return [];
  const issues: Issue[] = [];
  if (q.contractAmountKrw === null) issues.push({ path: ['contractAmountKrw'], message: 'contracted needs contractAmountKrw' });
  if (q.contractDate === null) issues.push({ path: ['contractDate'], message: 'contracted needs contractDate' });
  return issues;
}

// 실제 지급액이 있으면 실제 지급일도 있어야 한다(날짜만 있는 것은 계획으로 본다)
function paidIssues(p: Pick<Payment, 'paidKrw' | 'paidDate'>): Issue[] {
  return p.paidKrw !== null && p.paidDate === null ? [{ path: ['paidDate'], message: 'paidKrw needs paidDate' }] : [];
}

const invalid = (issues: unknown) => ({ error: 'invalid_request', issues });

// 계약·지급 규칙은 위에서 400 으로 막고, 테이블의 CHECK 가 동시에 고쳐 합쳐진 결과까지 막는다. 그 경우는 409.
function isCheckViolation(err: unknown): boolean {
  for (let e: unknown = err; e instanceof Error; e = e.cause) {
    if (e.message.includes('CHECK constraint failed')) return true;
  }
  return false;
}

app.get('/stages/:key/quotes', async (c) => {
  const key = c.req.param('key');
  if (!isStageKey(key)) return c.json({ error: 'Not Found' }, 404);
  const db = getDb(c.env.DB);
  // 기록과 지급 줄을 한 batch(한 스냅샷)로 읽는다
  const [rows, paymentRows] = await db.batch([
    db.select().from(quotes).where(eq(quotes.stageKey, key)),
    paymentsQuery(db, sql`(select ${quotes.id} from ${quotes} where ${quotes.stageKey} = ${key})`),
  ]);
  const ps = groupPayments(paymentRows);
  const list = rows.flatMap((r) => toQuote(r, ps.get(r.id) ?? []) ?? []).sort(compareQuotes);
  return c.json({ quotes: list });
});

app.post('/stages/:key/quotes', async (c) => {
  const key = c.req.param('key');
  if (!isStageKey(key)) return c.json({ error: 'Not Found' }, 404);
  const parsed = quoteCreate.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(invalid(parsed.error.issues), 400);
  const { candidateId = null, vendorName: givenName, ...body } = parsed.data;
  const issues = contractIssues(body);
  if (issues.length > 0) return c.json(invalid(issues), 400);

  const db = getDb(c.env.DB);
  // 후보에 붙이면 이름은 지금 후보 이름으로 채운다(보낸 이름은 쓰지 않는다)
  let name: string;
  if (candidateId !== null) {
    const [row] = await db.select().from(candidates).where(and(eq(candidates.id, candidateId), eq(candidates.stage, key)));
    const cand = row ? readCandidate(row) : null;
    if (!cand) return c.json({ error: 'unknown_candidate' }, 400);
    name = cand.name;
  } else if (givenName !== undefined) {
    name = givenName;
  } else {
    return c.json(invalid([{ path: ['vendorName'], message: 'vendorName is required without candidateId' }]), 400);
  }

  const user = c.get('user');
  const now = nowMs();
  const id = crypto.randomUUID();
  const { items, ...rest } = body;
  const [[row]] = await db.batch([
    db
      .insert(quotes)
      .values({ id, stageKey: key, candidateId, vendorName: name, ...rest, itemsJson: JSON.stringify(items), updatedBy: user, updatedAt: now })
      .returning(),
    changeLogInsert(db, { entity: 'quote', entityId: id, action: 'create', userId: user, before: null, at: now }),
  ]);
  return c.json(toQuote(row, []), 201);
});

app.patch('/quotes/:id', async (c) => {
  const id = c.req.param('id');
  const parsed = quotePatch.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(invalid(parsed.error.issues), 400);

  const db = getDb(c.env.DB);
  const [beforeRow] = await db.select().from(quotes).where(eq(quotes.id, id));
  const before = beforeRow && toQuoteFields(beforeRow);
  if (!before) return c.json({ error: 'Not Found' }, 404);
  const issues = contractIssues({ ...before, ...parsed.data });
  if (issues.length > 0) return c.json(invalid(issues), 400);

  const user = c.get('user');
  const now = nowMs();
  // 후보에 붙은 기록의 이름은 후보 이름이다. 보낸 이름은 무시한다(다른 칸은 바꾼다).
  const { items, vendorName: givenName, ...fields } = parsed.data;
  const rest = before.candidateId === null && givenName !== undefined ? { ...fields, vendorName: givenName } : fields;
  try {
    const [, updated] = await db.batch([
      changeLogInsertWhere(db, quotes, eq(quotes.id, id), { entity: 'quote', entityId: id, action: 'update', userId: user, before, at: now }),
      db
        .update(quotes)
        .set({ ...rest, ...(items === undefined ? {} : { itemsJson: JSON.stringify(items) }), updatedBy: user, updatedAt: now })
        .where(eq(quotes.id, id))
        .returning({ id: quotes.id }),
    ]);
    if (updated.length === 0) return c.json({ error: 'Not Found' }, 404);
  } catch (err) {
    if (isCheckViolation(err)) return c.json({ error: 'conflict' }, 409);
    throw err;
  }
  const quote = await loadQuote(db, id);
  return quote ? c.json(quote) : c.json({ error: 'Not Found' }, 404);
});

// 확인 표시(price_marks.quote_id)가 가리키는 기록은 지우지 않는다. 확인할 때 근거로 삼은 상담 기록이기 때문이다.
// 지울 때 지급 줄도 같이 지우고, 이력에는 지급 줄을 포함한 기록 전체를 남긴다.
app.delete('/quotes/:id', async (c) => {
  const id = c.req.param('id');
  const db = getDb(c.env.DB);
  const before = await loadQuote(db, id);
  if (!before) return c.json({ error: 'Not Found' }, 404);
  const [mark] = await db.select({ id: priceMarks.id }).from(priceMarks).where(eq(priceMarks.quoteId, id)).limit(1);
  if (mark) return c.json({ error: 'linked_to_confirmation' }, 409);

  const user = c.get('user');
  const now = nowMs();
  // 세 문장이 같은 조건(아직 있고 연결된 표시가 없다)을 본다. 확인과 삭제 사이에 표시가 붙으면 아무것도 지우지 않는다.
  const deletable = and(eq(quotes.id, id), notExists(db.select({ one: sql`1` }).from(priceMarks).where(eq(priceMarks.quoteId, id))));
  const [, , deleted] = await db.batch([
    changeLogInsertWhere(db, quotes, deletable, { entity: 'quote', entityId: id, action: 'delete', userId: user, before, at: now }),
    db.delete(payments).where(and(eq(payments.quoteId, id), exists(db.select({ one: sql`1` }).from(quotes).where(deletable)))),
    db.delete(quotes).where(deletable).returning({ id: quotes.id }),
  ]);
  if (deleted.length === 0) {
    const [still] = await db.select({ id: quotes.id }).from(quotes).where(eq(quotes.id, id));
    return still ? c.json({ error: 'linked_to_confirmation' }, 409) : c.json({ error: 'Not Found' }, 404);
  }
  return c.body(null, 204);
});

app.post('/quotes/:id/payments', async (c) => {
  const quoteId = c.req.param('id');
  const parsed = paymentCreate.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(invalid(parsed.error.issues), 400);
  const issues = paidIssues(parsed.data);
  if (issues.length > 0) return c.json(invalid(issues), 400);

  const db = getDb(c.env.DB);
  const [quote] = await db.select({ id: quotes.id }).from(quotes).where(eq(quotes.id, quoteId));
  if (!quote) return c.json({ error: 'Not Found' }, 404);

  const user = c.get('user');
  const now = nowMs();
  const p = { id: crypto.randomUUID(), quoteId, ...parsed.data };
  // 기록이 아직 있을 때만 넣는다(그 사이 지워졌으면 아무것도 넣지 않는다)
  const [inserted] = await db.batch([
    db
      .insert(payments)
      .select((qb) =>
        qb
          .select({
            id: sql<string>`${p.id}`.as('id'),
            quoteId: quotes.id,
            kind: sql<Payment['kind']>`${p.kind}`.as('kind'),
            plannedKrw: sql<number>`${p.plannedKrw}`.as('planned_krw'),
            plannedDate: sql<string | null>`${p.plannedDate}`.as('planned_date'),
            paidKrw: sql<number | null>`${p.paidKrw}`.as('paid_krw'),
            paidDate: sql<string | null>`${p.paidDate}`.as('paid_date'),
            createdAt: sql<number>`${now}`.as('created_at'),
          })
          .from(quotes)
          .where(eq(quotes.id, quoteId)),
      )
      .returning(),
    touchQuoteOfPayment(db, p.id, user, now),
    changeLogInsertWhere(db, payments, eq(payments.id, p.id), { entity: 'payment', entityId: p.id, action: 'create', userId: user, before: null, at: now }),
  ]);
  if (inserted.length === 0) return c.json({ error: 'Not Found' }, 404);
  return c.json(toPayment(inserted[0]), 201);
});

app.patch('/payments/:id', async (c) => {
  const id = c.req.param('id');
  const parsed = paymentPatch.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(invalid(parsed.error.issues), 400);

  const db = getDb(c.env.DB);
  const [beforeRow] = await db.select().from(payments).where(eq(payments.id, id));
  if (!beforeRow) return c.json({ error: 'Not Found' }, 404);
  const before = toPayment(beforeRow);
  const issues = paidIssues({ ...before, ...parsed.data });
  if (issues.length > 0) return c.json(invalid(issues), 400);

  const user = c.get('user');
  const now = nowMs();
  try {
    const [, [updated]] = await db.batch([
      changeLogInsertWhere(db, payments, eq(payments.id, id), { entity: 'payment', entityId: id, action: 'update', userId: user, before, at: now }),
      db.update(payments).set(parsed.data).where(eq(payments.id, id)).returning(),
      touchQuoteOfPayment(db, id, user, now),
    ]);
    if (!updated) return c.json({ error: 'Not Found' }, 404);
    return c.json(toPayment(updated));
  } catch (err) {
    if (isCheckViolation(err)) return c.json({ error: 'conflict' }, 409);
    throw err;
  }
});

app.delete('/payments/:id', async (c) => {
  const id = c.req.param('id');
  const db = getDb(c.env.DB);
  const [beforeRow] = await db.select().from(payments).where(eq(payments.id, id));
  if (!beforeRow) return c.json({ error: 'Not Found' }, 404);

  const user = c.get('user');
  const now = nowMs();
  const [, , deleted] = await db.batch([
    changeLogInsertWhere(db, payments, eq(payments.id, id), {
      entity: 'payment',
      entityId: id,
      action: 'delete',
      userId: user,
      before: toPayment(beforeRow),
      at: now,
    }),
    touchQuoteOfPayment(db, id, user, now),
    db.delete(payments).where(eq(payments.id, id)).returning({ id: payments.id }),
  ]);
  if (deleted.length === 0) return c.json({ error: 'Not Found' }, 404);
  return c.body(null, 204);
});

export default app;
