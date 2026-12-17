import { useState, type FormEvent } from 'react';

export type LoginResult = 'ok' | 'invalid' | 'locked' | 'error';

const MESSAGES: Record<Exclude<LoginResult, 'ok'>, string> = {
  invalid: '이름이나 비밀번호가 맞지 않습니다',
  locked: '잠시 뒤에 다시 시도해 주세요',
  error: '로그인하지 못했습니다. 잠시 뒤에 다시 시도해 주세요',
};

export default function Login({ onLogin }: { onLogin: (name: string, password: string) => Promise<LoginResult> }) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(null);
    const result = await onLogin(name.trim(), password).catch((): LoginResult => 'error');
    if (result !== 'ok') {
      setMessage(MESSAGES[result]);
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-6">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-stone-200">
        <h1 className="text-center text-xl font-semibold">결혼 준비 플래너</h1>
        <label className="block space-y-1.5">
          <span className="text-sm text-stone-600">이름</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="username"
            required
            className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-base outline-none focus:border-stone-500"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-stone-600">비밀번호</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
            className="w-full rounded-lg border border-stone-300 px-3 py-2.5 text-base outline-none focus:border-stone-500"
          />
        </label>
        {message && (
          <p role="alert" className="text-sm text-rose-600">
            {message}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-stone-900 py-2.5 font-medium text-white disabled:opacity-50"
        >
          {busy ? '확인 중...' : '들어가기'}
        </button>
      </form>
    </main>
  );
}
