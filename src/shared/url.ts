// 주소 검사. 화면도 쓰므로 zod 같은 무거운 의존 없이 둔다.

// 공백·제어 문자가 없고 http:// 또는 https:// 로 시작하며, URL 로 읽히는 것만 받는다.
export function isHttpUrl(s: string): boolean {
  if (!/^https?:\/\/[^\s\u0000-\u001f\u007f]+$/i.test(s)) return false;
  try {
    const u = new URL(s);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '';
  } catch {
    return false;
  }
}
