// 현재 시각(epoch ms). 테스트는 vi.useFakeTimers({ toFake: ['Date'] }) 로 옮긴다.
export function nowMs(): number {
  return Date.now();
}
