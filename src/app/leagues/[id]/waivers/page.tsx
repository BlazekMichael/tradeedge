import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AppShell, Loading, Notice, TagBadge } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { loadTradeInput } from '@/lib/trades/load';
import { rankWaivers, type WaiverKind } from '@/lib/trades/waivers';
import { loadFreeAgents } from '@/lib/trades/waiversLoad';

type Params = Promise<{ id: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const KIND: Record<WaiverKind, { label: string; cls: string }> = {
  starter: { label: 'Starter', cls: 'bg-emerald-600 text-white' },
  stash: { label: 'Stash', cls: 'bg-amber-100 text-amber-900' },
  depth: { label: 'Depth', cls: 'bg-zinc-100 text-zinc-800' },
};

async function Content({ params }: { params: Params }) {
  const [{ supabase, user }, { id }] = await Promise.all([requireUser(), params]);
  if (!UUID.test(id)) notFound();
  const loaded = await loadTradeInput(supabase, id);
  if (!loaded) notFound();

  const me = loaded.input.teams.find((t) => t.isMine);
  const ready = loaded.hasValues && !!me;
  const picks = ready ? rankWaivers(loaded.input, await loadFreeAgents(loaded)) : [];

  return (
    <AppShell email={user.email ?? ''}>
      <div className="mb-1 text-sm"><Link href={`/leagues/${id}`} className="text-zinc-500 underline">Back to {loaded.leagueName}</Link></div>
      <h1>Waiver pickups</h1>
      <p className="mt-1 text-sm text-zinc-500">{loaded.formatLabel}</p>

      <div className="mt-4 space-y-2">
        {!loaded.hasValues && <Notice kind="info">Market values for this format are still loading, so pickups are not available yet.</Notice>}
        {loaded.hasValues && !me && <Notice kind="info">Your team was not found in this league. Refresh the league from its page.</Notice>}
      </div>

      {ready && (
        <section className="mt-6">
          {picks.length === 0 ? (
            <div className="border-[3px] border-dashed border-ink bg-white p-8 text-center text-sm text-zinc-500">
              Nobody available would clearly help right now. Your roster is already ahead of the free agents, or the
              league data has just refreshed. Check again after the next update.
            </div>
          ) : (
            <ul className="space-y-3">
              {picks.map((w) => (
                <li key={w.player.id} className="border-[3px] border-ink bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3>{w.player.name}</h3>
                      <span className={`pixel-badge ${KIND[w.kind].cls}`}>{KIND[w.kind].label}</span>
                      <TagBadge tag={w.player.tag} />
                    </div>
                    <span className="text-sm text-zinc-500">
                      {w.player.position} · {w.player.team ?? 'FA'}
                      {w.player.age != null ? ` · ${Math.round(w.player.age)}y` : ''} · value {w.player.value}
                    </span>
                  </div>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{w.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                  {w.drop && (
                    <p className="mt-2 text-sm">
                      <span className="pixel-badge mr-2 bg-amber-100 text-amber-900">Drop</span>
                      {w.drop.name} <span className="text-zinc-500">({w.drop.position}, value {w.drop.value || 'none'})</span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-zinc-500">
            Ranked by what each player adds to your team by your outlook, with extra credit for production the market is
            slow to price in. Free agents are everyone with a score in this format who is not on a roster in your league.
            Waiver priority and claim budgets are not considered; claim in Sleeper.
          </p>
        </section>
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
