import Link from 'next/link';
import { AppShell, btn, btnGhost } from '@/components/ui';

export default function Home() {
  return (
    <AppShell email={null}>
      <div className="py-8 text-center">
        <h1 className="text-xl leading-relaxed sm:text-2xl">
          <span className="text-[#d6003f]">TRADE</span>
          <span className="text-[#1d2b53]">EDGE</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-xl">
          Find buy-low and sell-high trade targets by comparing what players produce with what the market
          thinks they are worth. Link your Sleeper league to see your roster through that lens.
        </p>
        <div className="mt-8">
          <Link href="/dashboard" className={`${btn} blink-btn`}>Press start</Link>
        </div>
        <div className="mt-5 flex flex-wrap justify-center gap-4">
          <Link href="/signup" className={btnGhost}>New game</Link>
          <Link href="/login" className={btnGhost}>Continue</Link>
          <Link href="/explore" className={btnGhost}>Explore players</Link>
        </div>
      </div>
    </AppShell>
  );
}
