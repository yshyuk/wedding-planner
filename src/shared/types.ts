// Worker·화면·조사 프로그램이 함께 쓰는 타입. Node 가 직접 실행하므로 타입만 지우면 되는 문법만 쓴다.

export const USER_IDS = ['u1', 'u2'] as const;

export type UserId = (typeof USER_IDS)[number];
