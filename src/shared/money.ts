// 금액(원 단위 정수)을 화면용 글로 줄여 쓴다. Node 가 직접 실행하므로 타입만 지우면 되는 문법만 쓴다.

const MAN = 10_000;

// 금액 입력(견적·지급·전체 예산·단계 배분)의 상한. 서버 검사와 화면 검사가 같은 값을 쓴다. 합계가 안전한 정수를 넘지 않게 한다.
export const MAX_KRW = 100_000_000_000;
const EOK_IN_MAN = 10_000;

const withCommas = (n: number, maxFraction = 0) =>
  n.toLocaleString('en-US', { maximumFractionDigits: maxFraction });

// 0~9,999원은 "7,700원", 1억 미만은 "2,010만"·"7.8만"(소수 한 자리), 1억 이상은 "1억 2,000만"(만 원 아래 반올림).
export function formatManwon(krw: number): string {
  if (krw < 0) return `-${formatManwon(-krw)}`;
  if (krw < MAN) return `${withCommas(krw)}원`;

  const manwon = Math.round(krw / MAN);
  if (manwon < EOK_IN_MAN) {
    return `${withCommas(Math.round((krw / MAN) * 10) / 10, 1)}만`;
  }
  const eok = Math.floor(manwon / EOK_IN_MAN);
  const rest = manwon % EOK_IN_MAN;
  return rest === 0 ? `${withCommas(eok)}억` : `${withCommas(eok)}억 ${withCommas(rest)}만`;
}
