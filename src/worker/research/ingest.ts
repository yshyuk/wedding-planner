// 조사 결과를 저장하고 후보를 갱신하는 문장들. 설계서 §6.3 "이후 동작".
//
// 이 문장들은 실행하지 않고 돌려준다. completeAttempt(attempts.ts)가 요청을 done 으로 바꾸는 문장과 한 batch 에
// 넣어, "요청이 done 인데 후보가 없는" 순간이 생기지 않게 한다. 모든 문장은 같은 조건(live: 이 시도가 아직 살아 있는
// 현재 시도)일 때만 행을 쓴다. batch 는 한 트랜잭션이고 이 문장들은 요청 행을 바꾸지 않으므로, 조건은 batch 안의
// 모든 문장에서 같은 값이다. 늦게 왔거나 두 번째로 온 결과는 아무것도 남기지 않는다.
//
// 후보는 단계 + 이름을 맞춘 값(name_key)으로 찾는다. 있으면 data_json·last_result_id·last_researched_at 만 바꾸고,
// 사용자가 남긴 interest 와 price_marks 는 건드리지 않는다. 이번 결과에 없는 예전 후보는 그대로 둔다.
import { sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { ResearchResult } from '../../shared/research/schema.ts';
import type { DB } from '../db/client';
import { candidates, researchRequests, researchResults } from '../db/schema';

// 옛 이름을 밝힌 괄호('(구 …)', '(옛 …)', '(舊 …)')만 지우고, 모든 공백을 지우고 소문자로.
// '강동웨딩KDW (구 강동웨딩문화센터)' 와 ' 강동웨딩 kdw ' 는 같다. 지점명 괄호('더채플 (청담)')는 남겨 다른 지점을 합치지 않는다.
// '구'·'옛' 뒤에는 공백이나 ':' 가 있어야 옛 이름 표기로 본다('(구로점)' 은 지점명). 전각 괄호는 반각으로 맞춘다.
// 남는 것이 없으면 원래 이름(앞뒤 공백 제거, 소문자)을 쓴다. 이름 모를 업체끼리 '' 로 합쳐지지 않게.
const FORMER_NAME = /\(\s*(?:(?:구|옛)[\s:]|舊)[^()]*\)/g;

const halfWidthParens = (s: string) => s.replace(/（/g, '(').replace(/）/g, ')');

export function normalizeVenueName(name: string): string {
  const key = halfWidthParens(name).replace(FORMER_NAME, '').replace(/\s+/g, '').toLowerCase();
  return key !== '' ? key : name.trim().toLowerCase();
}

// 한 결과 안의 후보마다 name_key. 앞의 후보와 키가 겹치면 덮지 않고 뒤의 것에 다른 키를 준다:
// 먼저 이름 전체(공백 제거·소문자, 옛 이름 괄호 포함), 그것도 겹치면 '<키>#2', '#3' … 가운데 처음 비는 것.
// 결과 안 순서만으로 정해지므로 같은 결과를 다시 받으면 같은 키가 나온다.
export function candidateKeys(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const key = normalizeVenueName(name);
    let chosen = key;
    if (used.has(chosen)) chosen = halfWidthParens(name).replace(/\s+/g, '').toLowerCase();
    for (let n = 2; used.has(chosen); n++) chosen = `${key}#${n}`;
    used.add(chosen);
    return chosen;
  });
}

export function ingestStatements(
  db: DB,
  a: { live: SQL; stage: string; requestId: string; attemptId: string; raw: unknown; result: ResearchResult; now: number },
): BatchItem<'sqlite'>[] {
  const resultId = crypto.randomUUID();
  const { result, now } = a;

  const saveResult = db.insert(researchResults).select((qb) =>
    qb
      .select({
        id: sql<string>`${resultId}`.as('id'),
        stage: sql<string>`${a.stage}`.as('stage'),
        requestId: researchRequests.id,
        attemptId: sql<string>`${a.attemptId}`.as('attempt_id'),
        summary: sql<string>`${result.summary}`.as('summary'),
        statsJson: sql<string>`${JSON.stringify(result.stats)}`.as('stats_json'),
        rawJson: sql<string>`${JSON.stringify(a.raw)}`.as('raw_json'),
        createdAt: sql<number>`${now}`.as('created_at'),
      })
      .from(researchRequests)
      .where(a.live),
  );

  // 한 결과 안의 키는 candidateKeys 가 서로 다르게 정한다(한 곳이 다른 곳을 덮지 않는다).
  const keys = candidateKeys(result.candidates.map((cand) => cand.name));
  const upserts = result.candidates.map((cand, i) =>
    db
      .insert(candidates)
      .select((qb) =>
        qb
          .select({
            id: sql<string>`${crypto.randomUUID()}`.as('id'),
            stage: sql<string>`${a.stage}`.as('stage'),
            nameKey: sql<string>`${keys[i]}`.as('name_key'),
            dataJson: sql<string>`${JSON.stringify(cand)}`.as('data_json'),
            interest: sql<'none'>`'none'`.as('interest'),
            lastResultId: sql<string>`${resultId}`.as('last_result_id'),
            lastResearchedAt: sql<number>`${now}`.as('last_researched_at'),
            updatedBy: sql<null>`null`.as('updated_by'),
            updatedAt: sql<number>`${now}`.as('updated_at'),
          })
          .from(researchRequests)
          .where(a.live),
      )
      .onConflictDoUpdate({
        target: [candidates.stage, candidates.nameKey],
        set: {
          dataJson: sql`excluded.data_json`,
          lastResultId: sql`excluded.last_result_id`,
          lastResearchedAt: sql`excluded.last_researched_at`,
        },
      }),
  );

  return [saveResult, ...upserts];
}
