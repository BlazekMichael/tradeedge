import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AppShell, Loading, Notice, TagBadge } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { loadTradeInput } from '@/lib/trades/load';
import { startSit, type Ranked } from '@/lib/trades/startsit';

type Params = Promise<{ id: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const n1 = (n: number | null) => (n == null ? '—' : n.toFixed(1));

function Who({ r }: { r: Ranked }) {
  return (
    <span>
      <Link href={`/players/${r.asset.id}`} className="underline">{r.asset.name}</Link>{' '}
      <span className="text-sm text-zinc-500">{r.asset.position} · {r.asset.team ?? 'FA'}</span>
      {r.note && <span className={`pixel-badge ml-2 ${r.out ? 'bg-red-600 text-white' : 'bg-amber-100 text-amber-900'}`}>{r.note}</span>}
    </span>
  );
}

async function Content({ params }: { params: Params }) {
  const [{ id }, { supabase, user }] = await Promise.all([params, requireUser()]);
  if (!UUID.test(id)) notFound();
  const loaded = await loadTradeInput(supabase, id);
  if (!loaded) notFound();
  const me = loaded.input.teams.find((t) => t.isMine);
  const r = me ? startSit(me.assets, loaded.input.slots) : null;

  return (
    <AppShell email={user.email ?? ''}>
      <div className="mb-1 text-sm"><Link href={`/leagues/${id}`} className="text-zinc-500 underline">Back to {loaded.leagueName}</Link></div>
      <h1>Start / sit</h1>
      <p className="mt-1 text-sm text-zinc-500">Ranked by expected and actual points per game, with injury designations from Sleeper. Matchups are not factored in, so use this as a tiebreaker for close calls.</p>
      {!me && <div className="mt-4"><Notice kind="info">Your team was not found in this league. Refresh the league from its page.</Notice></div>}

      {r && (
        <>
          {r.alerts.length > 0 && (
            <section className="mt-4 space-y-2">
              {r.alerts.map((a) => (
                <Notice key={a.player.asset.id} kind="info">
                  {a.player.asset.name} is listed {a.player.note}.{' '}
                  {a.replacement ? `Healthy bench option: ${a.replacement.asset.name} (${a.replacement.asset.position}, ${n1(a.replacement.points)} pts/g).` : 'No healthy bench player fits that slot.'}
                </Notice>
              ))}
            </section>
          )}

          <section className="mt-6">
            <h2 className="mb-2 text-ink">Recommended lineup</h2>
            <ul className="divide-y divide-zinc-200 border-[3px] border-ink bg-white text-base">
              {r.slots.map((s, i) => (
                <li key={`${s.slot}${i}`} className="flex flex-wrap items-center justify-between gap-2 p-2">
                  <span className="flex items-center gap-3"><span className="pixel-badge w-20 justify-center bg-[#1d2b53] text-white">{s.slot.replace('SUPER_FLEX', 'SFLEX')}</span>{s.pick ? <Who r={s.pick} /> : <span className="text-zinc-500">Nobody available</span>}</span>
                  <span className="flex items-center gap-2 text-sm">
                    {s.pick && <TagBadge tag={s.pick.asset.tag} />}
                    {s.pick && <span className="tabular-nums">{n1(s.pick.points)} pts/g</span>}
                    {s.swap && <span className="text-amber-700">Close call: {s.swap.asset.name} ({n1(s.swap.points)})</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-6">
            <h2 className="mb-2 text-ink">Bench</h2>
            {r.bench.length === 0 ? <p className="text-base text-zinc-500">Nobody on the bench.</p> : (
              <ul className="divide-y divide-zinc-200 border-[3px] border-ink bg-white text-base">
                {r.bench.map((b) => (
                  <li key={b.asset.id} className="flex items-center justify-between gap-2 p-2"><Who r={b} /><span className="text-sm tabular-nums">{n1(b.points)} pts/g</span></li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </AppShell>
  );
}

export default function Page({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} />
    </Suspense>
  );
}
