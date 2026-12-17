// 조사 입력과 결과의 형식. Worker·화면·조사 프로그램이 같은 정의를 쓴다.
// 결과 스키마는 claude --json-schema 에 넘기므로 순수 JSON Schema 로 옮길 수 있는 것만 쓰고,
// 여러 칸을 함께 보는 규칙은 스키마 밖의 checkCrossRules() 에서 검사한다.
// 총액은 이 형식에 없다. 조사 모델은 줄의 구성만 밝히고, 더하기는 앱이 한다.
import { z } from 'zod';
import { isRegionCode } from '../regions.ts';
import { OPTION_CODES } from './options.ts';
import { isHttpUrl } from '../url.ts';

// ── 조사 입력 ────────────────────────────────────────────────

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export const researchInputSchema = z
  .object({
    stage: z.literal('venue'),
    regions: z.array(z.string().refine(isRegionCode, '목록에 없는 지역')).min(1).max(50),
    guestCount: z.int().min(1).max(2000),
    periodStart: z.string().regex(MONTH),
    periodEnd: z.string().regex(MONTH),
    budgetKrw: z.int().min(0).nullable(),
    options: z
      .array(z.enum(OPTION_CODES))
      .max(OPTION_CODES.length)
      .refine((xs) => new Set(xs).size === xs.length, '조건이 중복됨'),
  })
  .strict()
  .refine((v) => v.periodStart <= v.periodEnd, { message: '시작 월이 끝 월보다 늦음', path: ['periodEnd'] });

export type ResearchInput = z.infer<typeof researchInputSchema>;

// ── 조사 결과 ────────────────────────────────────────────────

// 글자 수 상한: 한 칸이 수 MB 가 되지 않게 막는 값이다. 화면에서는 React 텍스트로만 그린다.
const text = (max: number) => z.string().max(max);
const KEY = text(64).min(1);
const URL_TEXT = text(2000);
const krw = () => z.int().min(0);

const gradeSchema = z.enum(['original', 'republished', 'estimated']);

const priceItemSchema = z.object({
  key: KEY,
  kind: z.enum(['rental', 'meal', 'decoration', 'other']),
  label: text(200),
  hallKey: KEY.nullable(),
  season: z.enum(['peak', 'offpeak', 'any']),
  condition: text(500),
  amountKrw: krw().nullable(),
  amountMaxKrw: krw().nullable(),
  unit: z.enum(['per_person', 'per_event', 'per_item']),
  role: z.enum(['required', 'included', 'optional']),
  grade: gradeSchema,
  republishedBy: text(200).nullable(),
  claimedOrigin: text(200).nullable(),
  asOf: text(32).nullable(),
  sourceUrl: URL_TEXT.nullable(),
  needsCheck: z.boolean(),
  checkReason: text(500).nullable(),
});

const totalLineSchema = z.object({
  // 이 줄(홀·시기)의 최소 보증 인원. 0 은 보증 조건이 없다고 확인한 것, null·없음은 모름.
  minimumGuests: z.int().min(0).max(10_000).nullable().optional(),
  label: text(100),
  parts: z
    .array(
      z.object({
        itemKey: KEY,
        multiplier: z.enum(['guests', 'once']),
        bound: z.enum(['low', 'high']),
      }),
    )
    .max(20),
});

const hallSchema = z.object({
  key: KEY,
  name: text(200),
  capacity: z.int().min(0).nullable(),
  capacityVerified: z.boolean(),
});

const candidateSchema = z.object({
  name: text(200),
  area: text(100),
  basics: text(2000),
  halls: z.array(hallSchema).max(20),
  priceItems: z.array(priceItemSchema).max(60),
  totalLines: z.array(totalLineSchema).max(20),
  sources: z.array(URL_TEXT).max(50),
  questions: z.array(text(500)).max(30),
});

const statSchema = z.object({
  kind: z.enum(['venue_only', 'wedding_total', 'other']),
  region: text(100),
  inRequestedRegion: z.boolean(),
  asOf: text(32),
  includes: text(200),
  amountKrw: krw(),
  measure: z.enum(['mean', 'median']),
  sourceUrl: URL_TEXT,
  grade: gradeSchema,
});

export const MAX_CANDIDATES = 12;

export const researchResultSchema = z.object({
  summary: text(10_000),
  stats: z.array(statSchema).max(20),
  // 0곳은 형식 오류가 아니다(no_candidates 는 받는 쪽이 판단한다).
  candidates: z.array(candidateSchema).max(MAX_CANDIDATES),
  unreachableSources: z.array(URL_TEXT).max(50),
  notVerified: z.array(text(500)).max(50),
});

export type Grade = z.infer<typeof gradeSchema>;
export type PriceItem = z.infer<typeof priceItemSchema>;
export type ItemKind = PriceItem['kind'];
export type Season = PriceItem['season'];
export type TotalLine = z.infer<typeof totalLineSchema>;
export type Hall = z.infer<typeof hallSchema>;
export type Candidate = z.infer<typeof candidateSchema>;
export type Stat = z.infer<typeof statSchema>;
export type ResearchResult = z.infer<typeof researchResultSchema>;

export type FailReason = 'timeout' | 'invalid_format' | 'no_candidates' | 'login_expired' | 'rate_limited' | 'cli_missing' | 'cli_error';

// claude --json-schema 는 "$schema"(draft 2020-12) 선언을 알아보지 못해 거부한다(2026-12-11 실제 조사). 선언만 빼고 넘긴다.
export function researchResultJsonSchema(): Record<string, unknown> {
  const { $schema: _declared, ...schema } = z.toJSONSchema(researchResultSchema) as Record<string, unknown>;
  return schema;
}

// ── 검사 ─────────────────────────────────────────────────────

export const UNIT_SUSPECT_REASON = '금액 단위가 이상함';

// isHttpUrl 은 zod 없는 url.ts 에 있다(화면 번들에 zod 가 들어가지 않게). 기존 import 를 위해 여기서도 내보낸다.
export { isHttpUrl };

const isBlank = (s: string | null) => s === null || s.trim() === '';

function checkCrossRules(r: ResearchResult): string[] {
  const issues: string[] = [];

  r.stats.forEach((s, si) => {
    if (!isHttpUrl(s.sourceUrl)) issues.push(`stats[${si}].sourceUrl: http/https 링크가 아님`);
  });

  r.candidates.forEach((c, ci) => {
    const at = `candidates[${ci}]`;

    const hallKeys = new Set<string>();
    c.halls.forEach((h, hi) => {
      if (hallKeys.has(h.key)) issues.push(`${at}.halls[${hi}]: 홀 key '${h.key}' 중복`);
      hallKeys.add(h.key);
    });

    const items = new Map<string, PriceItem>();
    c.priceItems.forEach((p, pi) => {
      const ip = `${at}.priceItems[${pi}]`;
      if (items.has(p.key)) issues.push(`${ip}: 항목 key '${p.key}' 중복`);
      items.set(p.key, p);
      if (p.hallKey !== null && !hallKeys.has(p.hallKey)) issues.push(`${ip}: 없는 홀 '${p.hallKey}'`);
      if (p.amountKrw !== null && p.amountMaxKrw !== null && p.amountMaxKrw < p.amountKrw) {
        issues.push(`${ip}: amountMaxKrw 가 amountKrw 보다 작음`);
      }
      if (p.amountKrw === null && p.amountMaxKrw === null && !p.needsCheck) {
        issues.push(`${ip}: 금액이 없는데 확인 필요가 아님`);
      }
      if (p.needsCheck && isBlank(p.checkReason)) issues.push(`${ip}: 확인 필요의 이유가 비어 있음`);
      if (p.grade === 'republished' && isBlank(p.republishedBy)) issues.push(`${ip}: 전재 인용인데 옮겨 실은 곳이 비어 있음`);
      if (p.grade !== 'estimated' && p.sourceUrl === null) issues.push(`${ip}: 추정이 아닌데 출처 링크가 없음`);
      if (p.sourceUrl !== null && !isHttpUrl(p.sourceUrl)) issues.push(`${ip}.sourceUrl: http/https 링크가 아님`);
    });

    c.totalLines.forEach((line, li) => {
      line.parts.forEach((part, pi) => {
        const lp = `${at}.totalLines[${li}].parts[${pi}]`;
        const item = items.get(part.itemKey);
        if (!item) issues.push(`${lp}: 없는 항목 '${part.itemKey}'`);
        else if (item.role === 'optional') issues.push(`${lp}: 선택 항목 '${part.itemKey}' 을 더함`);
      });
    });

    c.sources.forEach((s, si) => {
      if (!isHttpUrl(s)) issues.push(`${at}.sources[${si}]: http/https 링크가 아님`);
    });
  });

  return issues;
}

function unitLooksWrong(p: PriceItem): boolean {
  const amounts = [p.amountKrw, p.amountMaxKrw].filter((a): a is number => a !== null);
  if (p.kind === 'meal' && p.unit === 'per_person') return amounts.some((a) => a < 10_000 || a > 1_000_000);
  if (p.kind === 'rental') return amounts.some((a) => a < 100_000);
  return false;
}

// 이미 확인 필요인 항목은 모델이 적은 이유를 남기고 뒤에 덧붙인다. 이미 붙은 이유는 다시 붙이지 않는다(검사를 두 번 거쳐도 같다).
function flagUnit(p: PriceItem): PriceItem {
  if (!unitLooksWrong(p)) return p;
  if (p.needsCheck && (p.checkReason ?? '').split('; ').includes(UNIT_SUSPECT_REASON)) return p;
  const checkReason = p.needsCheck && !isBlank(p.checkReason) ? `${p.checkReason}; ${UNIT_SUSPECT_REASON}` : UNIT_SUSPECT_REASON;
  return { ...p, needsCheck: true, checkReason };
}

// checkCrossRules() 와 같은 모양(candidates[0].priceItems[2].amountKrw)으로 적는다.
function formatPath(path: readonly PropertyKey[]): string {
  return path.map((k, i) => (typeof k === 'number' ? `[${k}]` : `${i === 0 ? '' : '.'}${String(k)}`)).join('');
}

export function validateResult(raw: unknown): { ok: true; result: ResearchResult } | { ok: false; issues: string[] } {
  const parsed = researchResultSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => `${formatPath(i.path) || '(전체)'}: ${i.message}`),
    };
  }
  const issues = checkCrossRules(parsed.data);
  if (issues.length > 0) return { ok: false, issues };
  // 입력을 바꾸지 않도록 새 객체로 만든다.
  const result: ResearchResult = {
    ...parsed.data,
    candidates: parsed.data.candidates.map((c) => ({ ...c, priceItems: c.priceItems.map(flagUnit) })),
  };
  return { ok: true, result };
}
