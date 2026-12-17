// 조사 실패 상세(fail_detail)에 남기는 글. 정해진 꼴의 진단값만 만든다.
// CLI 나 모델이 쓴 글은 여기에 넣지 않는다(조사 프로그램이 로컬 로그에만 남긴다).
// 조사 프로그램은 이 꼴로 만들어 보내고, 앱은 이 꼴이 아닌 글을 받으면 버리고 실패 이유 코드만 남긴다.

const ISSUE_PATH = /^[A-Za-z0-9_.[\]]+(?=: )/;
const WHOLE = '(전체)';
const MAX_PATHS = 20;

// validateResult() 의 오류 글("candidates[0].priceItems[2].unit: …")에서 위치만 뽑는다. 설명 글은 모델이 쓴 값을 품을 수 있어 버린다.
function issuePath(issue: string): string {
  return ISSUE_PATH.exec(issue)?.[0] ?? WHOLE;
}

export const failDetail = {
  exit: (code: number | null) => `CLI 종료 코드 ${code ?? '없음'}`,
  timeout: (seconds: number) => `시간 제한 ${seconds}초를 넘겨 끝냄`,
  overflow: (bytes: number) => `출력이 ${bytes} 바이트를 넘음`,
  noStructured: 'structured_output 없음',
  crashed: '조사 프로그램 실행 실패',
  tooLarge: '결과가 앱이 받는 크기(1MB)를 넘음',
  invalid(issues: readonly string[]): string {
    const paths = issues.slice(0, MAX_PATHS).map(issuePath);
    const rest = issues.length - paths.length;
    return `형식 오류 ${issues.length}건${paths.length > 0 ? `: ${paths.join(', ')}` : ''}${rest > 0 ? ` 외 ${rest}건` : ''}`;
  },
};

const PATH_LIST = String.raw`(?:[A-Za-z0-9_.[\]]{1,120}|\(전체\))(?:, (?:[A-Za-z0-9_.[\]]{1,120}|\(전체\))){0,${MAX_PATHS - 1}}`;

const SAFE: RegExp[] = [
  /^CLI 종료 코드 (?:-?\d{1,5}|없음)$/,
  /^시간 제한 \d{1,6}초를 넘겨 끝냄$/,
  /^출력이 \d{1,12} 바이트를 넘음$/,
  /^structured_output 없음$/,
  /^조사 프로그램 실행 실패$/,
  /^결과가 앱이 받는 크기\(1MB\)를 넘음$/,
  new RegExp(String.raw`^형식 오류 \d{1,6}건(?:: ${PATH_LIST})?(?: 외 \d{1,6}건)?$`),
];

// 받은 상세가 위의 꼴이면 그대로, 아니면 fallback(실패 이유 코드)을 돌려준다.
export function safeFailDetail(detail: string, fallback: string): string {
  return SAFE.some((re) => re.test(detail)) ? detail : fallback;
}
