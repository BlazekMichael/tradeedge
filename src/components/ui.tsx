import Link from 'next/link';
import { Suspense, type ReactNode } from 'react';
import { signOut } from '@/lib/auth/actions';
import SettingsBar from './SettingsBar';
import StadiumBoard from './StadiumBoard';

export const btn = 'pixel-btn';
export const btnGhost = 'pixel-btn-ghost';
export const input = 'pixel-input';

export function Loading() {
  return <p className="blink p-8 font-pixel text-xs uppercase">Loading...</p>;
}

export function Notice({ kind, children }: { kind: 'error' | 'info'; children: ReactNode }) {
  const c = kind === 'error' ? 'bg-red-600 text-white' : 'bg-sky-100 text-sky-900';
  return (
    <div className={`border-[3px] border-ink px-3 py-2 text-base ${c}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span className="mr-2 font-pixel text-[0.5rem] uppercase">{kind === 'error' ? 'Foul!' : 'Note'}</span>
      {children}
    </div>
  );
}

export function AppShell({ email, children }: { email?: string | null; children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="scoreboard">
        <div className="mx-auto flex h-full max-w-5xl items-center justify-between gap-3 px-3">
          <div className="flex items-center gap-4">
            <Link href={email ? '/dashboard' : '/'} className="font-pixel text-[0.7rem] uppercase leading-none sm:text-xs">
              <span className="text-[#ffec27]">Trade</span>Edge
            </Link>
            <nav className="flex gap-3 font-pixel text-[0.5rem] uppercase">
              <Link href="/explore" className="hover:text-[#ffec27]">Explore</Link>
              {email && <Link href="/dashboard" className="hover:text-[#ffec27]">Leagues</Link>}
            </nav>
          </div>
          <div className="flex items-center gap-2">
            {email ? (
              <>
                <span className="hidden max-w-[14rem] truncate text-base sm:inline">{email}</span>
                <form action={signOut}>
                  <button className={btnGhost}>Sign out</button>
                </form>
              </>
            ) : (
              <>
                <Link href="/login" className={btnGhost}>Sign in</Link>
                <Link href="/signup" className={btn}>Sign up</Link>
              </>
            )}
          </div>
        </div>
      </header>
      <div className="kickoff-spacer">
        {email ? <Suspense fallback={null}><StadiumBoard /></Suspense> : null}
      </div>
      <main className="pixel-card mx-auto mb-6 max-w-5xl px-4 py-5 sm:px-6">{children}</main>
      <footer className="mx-auto mb-8 max-w-5xl px-3 text-base">
        <span className="inline-block bg-[#1d2b53] px-2 py-1 text-[#fff1e8]">
          Values by{' '}
          <a className="underline" href="https://fantasycalc.com" target="_blank" rel="noreferrer">
            FantasyCalc
          </a>
          . League data from Sleeper. Stats from nflverse.{' '}
          <Link href="/status" className="underline">Status</Link>
        </span>
        <SettingsBar />
      </footer>
    </div>
  );
}

const TAGS: Record<string, { label: string; cls: string }> = {
  strong_buy: { label: 'Strong Buy', cls: 'bg-emerald-600 text-white' },
  buy: { label: 'Buy', cls: 'bg-emerald-100 text-emerald-900' },
  hold: { label: 'Hold', cls: 'bg-zinc-100 text-zinc-800' },
  sell: { label: 'Sell', cls: 'bg-amber-100 text-amber-900' },
  strong_sell: { label: 'Strong Sell', cls: 'bg-red-600 text-white' },
  elite_core: { label: 'Elite Core', cls: 'bg-indigo-600 text-white' },
  fade: { label: 'Fade', cls: 'bg-zinc-200 text-white' },
};

export function TagBadge({ tag }: { tag: string | null | undefined }) {
  const t = tag ? TAGS[tag] : null;
  if (!t) return <span className="text-base text-zinc-400">-</span>;
  return <span className={`pixel-badge ${t.cls}`}>{t.label}</span>;
}
