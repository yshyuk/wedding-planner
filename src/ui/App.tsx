import { useLayoutEffect } from 'react';
import { Link, Route, Routes, useLocation, useParams } from 'react-router';
import { clsx } from 'clsx';
import { ListChecks, Settings as SettingsIcon, Wallet } from 'lucide-react';
import { isStageKey } from '../shared/stages.ts';
import Budget from '@/ui/pages/Budget';
import Home from '@/ui/pages/Home';
import Settings from '@/ui/pages/Settings';
import Stage from '@/ui/pages/Stage';

const TABS = [
  { to: '/', label: '할 일', icon: ListChecks, match: (p: string) => p === '/' || p.startsWith('/stage/') },
  { to: '/budget', label: '예산', icon: Wallet, match: (p: string) => p.startsWith('/budget') },
  { to: '/settings', label: '설정', icon: SettingsIcon, match: (p: string) => p.startsWith('/settings') },
];

function TabBar() {
  const { pathname } = useLocation();
  return (
    <nav aria-label="결혼 준비" className="planner-nav fixed inset-x-0 bottom-0 z-10 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto flex max-w-xl">
        {TABS.map(({ to, label, icon: Icon, match }) => {
          const active = match(pathname);
          return (
            <li key={to} className="flex-1">
              <Link
                to={to}
                aria-current={active ? 'page' : undefined}
                className={clsx(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs',
                  active ? 'font-semibold text-teal-800' : 'text-stone-500',
                )}
              >
                <Icon size={22} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

// 단계가 바뀌면 화면을 새로 만든다(앞 단계의 내용이 남지 않게)
function StageRoute() {
  const { key = '' } = useParams();
  if (!isStageKey(key)) return <NotFound />;
  return <Stage key={key} stageKey={key} />;
}

function NotFound() {
  return (
    <div className="space-y-3 py-10 text-center">
      <p className="text-stone-600">없는 화면입니다</p>
      <Link to="/" className="text-teal-800 underline">
        지금 할 일로 가기
      </Link>
    </div>
  );
}

export default function App() {
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const overview = pathname === '/' || pathname === '/budget';
  return (
    <>
      <main className={clsx(
        'mx-auto max-w-xl px-4 pt-6 pb-[calc(5rem+env(safe-area-inset-bottom))]',
        overview && 'lg:max-w-5xl lg:pt-10',
      )}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/stage/:key" element={<StageRoute />} />
          <Route path="/budget" element={<Budget />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <TabBar />
    </>
  );
}
