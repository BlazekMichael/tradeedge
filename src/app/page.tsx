import Link from 'next/link';
import { btn, btnGhost } from '@/components/ui';

export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-24 text-center">
      <h1 className="text-4xl font-bold tracking-tight">TradeEdge</h1>
      <p className="mt-4 text-zinc-600 dark:text-zinc-400">
        Find buy-low and sell-high trade targets by comparing what players produce with what the market
        thinks they are worth. Link your Sleeper league to see your roster through that lens.
      </p>
      <div className="mt-8 flex justify-center gap-3">
        <Link href="/signup" className={btn}>
          Get started
        </Link>
        <Link href="/explore" className={btnGhost}>
          Explore players
        </Link>
        <Link href="/login" className={btnGhost}>
          Sign in
        </Link>
      </div>
      <p className="mt-16 text-xs text-zinc-500">
        Values by FantasyCalc. League data from Sleeper. Stats from nflverse.
      </p>
    </main>
  );
}
