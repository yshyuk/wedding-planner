// 조사 요청에서 고르는 조건. 사용자가 쓴 글 대신 이 목록의 코드만 조사 프로그램에 넘어간다.
// promptText 는 조사 지시문에 그대로 끼워 넣는 문구다.

export const OPTION_CODES = ['parking', 'subway', 'single_hall', 'chapel', 'hotel', 'outdoor', 'bright', 'dark', 'food'] as const;

export type OptionCode = (typeof OPTION_CODES)[number];

export const RESEARCH_OPTIONS: readonly { code: OptionCode; label: string; promptText: string }[] = [
  { code: 'parking', label: '주차 넉넉', promptText: '주차 공간이 넉넉한 곳' },
  { code: 'subway', label: '지하철 가까움', promptText: '지하철역에서 걸어서 가까운 곳' },
  { code: 'single_hall', label: '단독홀', promptText: '한 시간에 한 예식만 하는 단독홀' },
  { code: 'chapel', label: '채플 분위기', promptText: '채플(예배당) 분위기의 홀' },
  { code: 'hotel', label: '호텔', promptText: '호텔 예식장' },
  { code: 'outdoor', label: '야외·하우스', promptText: '야외 예식이나 하우스 웨딩이 가능한 곳' },
  { code: 'bright', label: '밝은 홀', promptText: '자연광이 드는 밝은 홀' },
  { code: 'dark', label: '어두운 홀', promptText: '조명 연출 위주의 어두운 홀' },
  { code: 'food', label: '식사 중시', promptText: '식사 맛과 구성이 좋다고 알려진 곳' },
];

// 후보마다 붙이는 "후기 찾아보기" 링크. 사용자의 휴대폰에서 열리는 네이버 검색 주소이고 조사 프로그램과 무관하다.
export function reviewSearchUrl(name: string): string {
  return 'https://search.naver.com/search.naver?query=' + encodeURIComponent(name + ' 후기');
}
