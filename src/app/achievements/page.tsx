import Link from 'next/link';
import { Suspense } from 'react';
import { AppShell, Loading } from '@/components/ui';
import { achievements } from '@/lib/achievements';
import { requireUser } from '@/lib/auth/session';

async function Content() {
  const { supabase, user } = await requireUser();
  const count = async (q: PromiseLike<{ count: number | null }>) => (await q).count ?? 0;
  const [leagues, saved, proposed, accepted, block] = await Promise.all([
    count(supabase.from('leagues').select('id', { count: 'exact', head: true })),
    count(supabase.from('saved_trades').select('id', { count: 'exact', head: true })),
    count(supabase.from('saved_trades').select('id', { count: 'exact', head: true }).eq('status', 'proposed')),
    count(supabase.from('saved_trades').select('id', { count: 'exact', head: true }).eq('status', 'accepted')),
    count(supabase.from('trade_block').select('id', { count: 'exact', head: true })),
  ]);
  const list = achievements({ leagues, saved, proposed, accepted, block });
  const got = list.filter((a) => a.earned).length;

  return (
    <AppShell email={user.email ?? ''}>
      <div className="mb-1 text-sm"><Link href="/dashboard" className="text-zinc-500 underline">Back to your leagues</Link></div>
      <h1>Trophy case</h1>
      <div className="scoreboard mt-3 flex flex-wrap gap-6 p-3 text-base">
        <span>BADGES <b>{got}/{list.length}</b></span>
        <span>LEAGUES <b>{leagues}</b></span>
        <span>IDEAS <b>{saved}</b></span>
        <span>ACCEPTED <b>{accepted}</b></span>
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {list.map((a) => (
          <li key={a.id} className={`border-[3px] border-ink p-3 text-base ${a.earned ? 'bg-[#c2f0c2]' : 'bg-white opacity-70'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{a.earned ? '★ ' : '☆ '}{a.title}</span>
              <span className="text-sm tabular-nums">{a.have}/{a.need}</span>
            </div>
            <p className="text-sm text-zinc-600">{a.text}</p>
          </li>
        ))}
      </ul>
    </AppShell>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <Content />
    </Suspense>
  );
}
