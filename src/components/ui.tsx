import Link from 'next/link';
import type { ReactNode } from 'react';
import { signOut } from '@/lib/auth/actions';

export const btn =
  'inline-flex items-center justify-center rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50';
export const btnGhost =
  'inline-flex items-center justify-center rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800';
export const input =
  'w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900';

export function Loading() {
  return <p className="p-8 text-sm text-zinc-500">Loading…</p>;
}

export function Notice({ kind, children }: { kind: 'error' | 'info'; children: ReactNode }) {
  const c =
    kind === 'error'
      ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200'
      : 'border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200';
  return <div className={`rounded-md border px-3 py-2 text-sm ${c}`}>{children}</div>;
}

export function AppShell({ email, children }: { email?: string | null; children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-5">
            <Link href={email ? '/dashboard' : '/'} className="font-semibold">
              TradeEdge
            </Link>
            <nav className="flex gap-4 text-sm text-zinc-600 dark:text-zinc-400">
              <Link href="/explore" className="hover:underline">Explore</Link>
              {email && <Link href="/dashboard" className="hover:underline">My leagues</Link>}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm">
            {email ? (
              <>
                <span className="hidden text-zinc-500 sm:inline">{email}</span>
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
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-5xl px-4 pb-8 text-xs text-zinc-500">
        Player values by{' '}
        <a className="underline" href="https://fantasycalc.com" target="_blank" rel="noreferrer">
          FantasyCalc
        </a>
        . League data from Sleeper. Stats from nflverse.
      </footer>
    </div>
  );
}

const TAGS: Record<string, { label: string; cls: string }> = {
  strong_buy: { label: 'Strong Buy', cls: 'bg-emerald-600 text-white' },
  buy: { label: 'Buy', cls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100' },
  hold: { label: 'Hold', cls: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200' },
  sell: { label: 'Sell', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100' },
  strong_sell: { label: 'Strong Sell', cls: 'bg-red-600 text-white' },
  elite_core: { label: 'Elite Core', cls: 'bg-indigo-600 text-white' },
  fade: { label: 'Fade', cls: 'bg-zinc-100 text-zinc-500 dark:bg-zinc-900 dark:text-zinc-500' },
};

export function TagBadge({ tag }: { tag: string | null | undefined }) {
  const t = tag ? TAGS[tag] : null;
  if (!t) return <span className="text-xs text-zinc-400">—</span>;
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${t.cls}`}>{t.label}</span>;
}
