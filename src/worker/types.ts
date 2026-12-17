import type { UserId } from '../shared/types.ts';

export type { UserId };

export type Bindings = {
  DB: D1Database;
  ASSETS: Fetcher;
  // wrangler secret (로컬은 .dev.vars)
  AUTH_SECRET: string;
  USER1_NAME: string;
  USER1_PASSWORD: string;
  USER2_NAME: string;
  USER2_PASSWORD: string;
  RESEARCHER_TOKEN: string;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    user: UserId;
  };
};
