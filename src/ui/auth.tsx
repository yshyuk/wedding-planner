import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { UserId } from '../shared/types.ts';
import { AUTH_EXPIRED_EVENT } from '@/ui/api';
import Login, { type LoginResult } from '@/ui/pages/Login';

export type Person = { id: UserId; name: string };
type Me = { user: Person; partner: Person };

type AuthContextValue = Me & { logout: () => Promise<void> };

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthGate');
  return ctx;
}

async function fetchMe(): Promise<Me | null> {
  const res = await fetch('/api/auth/me', { cache: 'no-store' });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`auth/me failed: ${res.status}`);
  return (await res.json()) as Me;
}

// /api/auth/me 로 로그인 여부를 정하고, 아니면 로그인 화면을 보여 준다.
export function AuthGate({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null | 'loading'>('loading');

  useEffect(() => {
    fetchMe()
      .then(setMe)
      .catch(() => setMe(null));

    const onExpired = () => setMe(null);
    // 앱을 오래 켜 둔 뒤 돌아왔을 때 세션 만료 감지 (네트워크 오류는 무시)
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      fetchMe()
        .then((next) => {
          if (next === null) setMe(null);
        })
        .catch(() => {});
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const login = useCallback(async (name: string, password: string): Promise<LoginResult> => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, password }),
    });
    if (res.status === 401) return 'invalid';
    if (res.status === 429) return 'locked';
    if (!res.ok) return 'error';
    const next = await fetchMe();
    if (!next) return 'error';
    setMe(next);
    return 'ok';
  }, []);

  const logout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setMe(null);
  }, []);

  if (me === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center text-sm text-stone-400">불러오는 중...</div>
    );
  }

  if (me === null) return <Login onLogin={login} />;

  return <AuthContext.Provider value={{ ...me, logout }}>{children}</AuthContext.Provider>;
}
