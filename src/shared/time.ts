// 한국 시간(KST, UTC+9, 일광 절약 없음) 기준 날짜 'YYYY-MM-DD' 와 월 'YYYY-MM'.

const KST_OFFSET_MS = 9 * 60 * 60_000;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function kstDate(ms: number): string {
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10);
}

export function kstMonth(ms: number): string {
  return kstDate(ms).slice(0, 7);
}

export function isValidMonth(s: string): boolean {
  return MONTH_RE.test(s);
}

// 형식뿐 아니라 실제로 있는 날인지(2월 30일 등)까지 본다.
export function isValidDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const year = Math.floor(total / 12);
  const mon = total - year * 12 + 1;
  return `${String(year).padStart(4, '0')}-${String(mon).padStart(2, '0')}`;
}

// 'YYYY-MM' 은 고정 폭이라 문자열 비교가 곧 시간 순서다.
export function compareMonth(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
