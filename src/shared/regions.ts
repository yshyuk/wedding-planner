// 지역은 목록에서만 고른다(조사에 넘어가는 값이라 자유 글을 받지 않는다).
// 17개 시·도와 서울 25개 구. 다른 시·도의 시·군·구는 필요할 때 여기에 더한다.

export type Region = { code: string; label: string; parent: string | null };

const PROVINCES: readonly Region[] = [
  { code: 'seoul', label: '서울특별시', parent: null },
  { code: 'busan', label: '부산광역시', parent: null },
  { code: 'daegu', label: '대구광역시', parent: null },
  { code: 'incheon', label: '인천광역시', parent: null },
  { code: 'gwangju', label: '광주광역시', parent: null },
  { code: 'daejeon', label: '대전광역시', parent: null },
  { code: 'ulsan', label: '울산광역시', parent: null },
  { code: 'sejong', label: '세종특별자치시', parent: null },
  { code: 'gyeonggi', label: '경기도', parent: null },
  { code: 'gangwon', label: '강원특별자치도', parent: null },
  { code: 'chungbuk', label: '충청북도', parent: null },
  { code: 'chungnam', label: '충청남도', parent: null },
  { code: 'jeonbuk', label: '전북특별자치도', parent: null },
  { code: 'jeonnam', label: '전라남도', parent: null },
  { code: 'gyeongbuk', label: '경상북도', parent: null },
  { code: 'gyeongnam', label: '경상남도', parent: null },
  { code: 'jeju', label: '제주특별자치도', parent: null },
];

const SEOUL_DISTRICTS: readonly [string, string][] = [
  ['jongno', '종로구'],
  ['jung', '중구'],
  ['yongsan', '용산구'],
  ['seongdong', '성동구'],
  ['gwangjin', '광진구'],
  ['dongdaemun', '동대문구'],
  ['jungnang', '중랑구'],
  ['seongbuk', '성북구'],
  ['gangbuk', '강북구'],
  ['dobong', '도봉구'],
  ['nowon', '노원구'],
  ['eunpyeong', '은평구'],
  ['seodaemun', '서대문구'],
  ['mapo', '마포구'],
  ['yangcheon', '양천구'],
  ['gangseo', '강서구'],
  ['guro', '구로구'],
  ['geumcheon', '금천구'],
  ['yeongdeungpo', '영등포구'],
  ['dongjak', '동작구'],
  ['gwanak', '관악구'],
  ['seocho', '서초구'],
  ['gangnam', '강남구'],
  ['songpa', '송파구'],
  ['gangdong', '강동구'],
];

export const REGIONS: readonly Region[] = [
  ...PROVINCES,
  ...SEOUL_DISTRICTS.map(([code, name]) => ({ code: `seoul/${code}`, label: `서울특별시 ${name}`, parent: 'seoul' })),
];

const BY_CODE = new Map(REGIONS.map((r) => [r.code, r]));

export function isRegionCode(code: string): boolean {
  return BY_CODE.has(code);
}

// 목록에 없는 코드는 그대로 돌려준다(화면이 깨지지 않게).
export function regionLabel(code: string): string {
  return BY_CODE.get(code)?.label ?? code;
}
