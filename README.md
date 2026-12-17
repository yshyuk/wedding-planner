# 결혼 준비 플래너

두 사람이 준비 일정과 할 일, 단계별 예산, 견적 및 납부 내역을 함께 관리하는 웹 앱입니다. React, Vite, Cloudflare Workers와 D1을 사용합니다.

## 로컬 실행

Node.js 22.13 이상과 npm을 준비합니다.

```sh
npm ci
cp .dev.vars.example .dev.vars
```

.dev.vars에 두 사용자 이름과 서로 다른 비밀번호를 설정합니다. AUTH_SECRET과 RESEARCHER_TOKEN은 각각 새로 생성한 무작위 문자열을 사용하세요. 예를 들어 터미널에서 각 값마다 `openssl rand -hex 32`를 실행할 수 있습니다.

```sh
npm run db:migrate:local
npm run dev
```

처음 실행하면 기본 단계와 공개 자료를 바탕으로 작성한 안내, 할 일 초안이 생성됩니다. 자동 예식장 조사에는 별도의 조사 프로그램이 필요하며 공개본에는 포함되지 않습니다.

## 검증

```sh
npm test
npm run build
```

실제 사용자 정보, 견적, 데이터베이스 파일과 배포용 설정은 커밋하지 마세요. wrangler.jsonc의 데이터베이스 ID는 로컬 개발용 자리표시자입니다.
