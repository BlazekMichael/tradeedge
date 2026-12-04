import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AppShell, Loading, Notice, TagBadge } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { loadTradeInput } from '@/lib/trades/load';
import { draftSeason, draftTargets, rankRookies } from '@/lib/trades/rookies';
import { loadRookies } from '@/lib/trades/rookiesLoad';
import { isPlayer } from '@/lib/trades/types';

type Params = Promise<{ id: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Content({ params }: { params: Params }) {
  const [{ id }, { supabase, user }] = await Promise.all([params, requireUser()]);
  if (!UUID.test(id)) notFound();
  const loaded = await loadTradeInput(supabase, id);
  if (!loaded) notFound();
  const me = loaded.input.teams.find((t) => t.isMine);
  const back = <div className="mb-1 text-sm"><Link href={`/leagues/${id}`} className="text-zinc-500 underline">Back to {loaded.leagueName}</Link></div>;

  if (loaded.formatId == null || !loaded.hasValues) {
    return <AppShell email={user.email ?? ''}>{back}<h1>Rookie board</h1><div className="mt-4"><Notice kind="info">Market values for this format are still loading.</Notice></div></AppShell>;
  }

  const rookies = rankRookies(await loadRookies(supabase, loaded.formatId, loaded.rosteredIds));
  const open = rookies.filter((r) => !r.rostered);
  const numTeams = loaded.input.teams.length;
  const allPicks = loaded.input.teams.flatMap((t) => t.assets.filter((a) => !isPlayer(a)));
  const season = draftSeason(allPicks);
  const myPicks = (me?.assets ?? []).filter((a) => !isPlayer(a) && a.pick && a.pick.season === season);
  const targets = draftTargets(rookies, myPicks, numTeams);

  return (
    <AppShell email={user.email ?? ''}>
      {back}
      <h1>Rookie board</h1>
      <p className="mt-1 text-sm text-zinc-500">{loaded.formatLabel} · rookies ranked by market value for your format. Already-rostered rookies are shown dimmed.</p>

      {!loaded.format.is_dynasty && <div className="mt-4"><Notice kind="info">Rookie picks are tracked for dynasty leagues. The ranking below still shows the incoming class.</Notice></div>}

      {targets.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-ink">Your picks{season ? ` (${season})` : ''}</h2>
          <ul className="space-y-2">
            {targets.map((t) => (
              <li key={t.pickId} className="border-[3px] border-ink bg-white p-3 text-base">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{t.label} <span className="text-sm text-zinc-500">· about pick {t.overall} overall</span></span>
                  {t.best ? <span>Likely best left: <Link href={`/players/${t.best.id}`} className="underline">{t.best.name}</Link> <span className="text-sm text-zinc-500">{t.best.position} · {t.best.value}</span> <TagBadge tag={t.best.tag} /></span> : <span className="text-zinc-500">Class is thin here</span>}
                </div>
                {t.alternates.length > 0 && <p className="mt-1 text-sm text-zinc-500">Also in range: {t.alternates.map((r) => `${r.name} (${r.position})`).join(', ')}</p>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-zinc-500">Assumes the teams ahead of you pick the highest market value available. Real drafts vary, so treat this as a starting list.</p>
        </section>
      )}

      <section className="mt-8">
        <h2 className="mb-2 text-ink">Rookie rankings ({open.length} available)</h2>
        {rookies.length === 0 ? (
          <Notice kind="info">No rookies with market values yet. Check again once FantasyCalc lists the class.</Notice>
        ) : (
          <ol className="divide-y divide-zinc-200 border-[3px] border-ink bg-white text-base">
            {rookies.slice(0, 60).map((r, i) => (
              <li key={r.id} className={`flex items-center justify-between gap-2 p-2 ${r.rostered ? 'opacity-50' : ''}`}>
                <span><span className="inline-block w-8 text-sm text-zinc-500">{i + 1}</span><Link href={`/players/${r.id}`} className="underline">{r.name}</Link> <span className="text-sm text-zinc-500">{r.position} · {r.team ?? 'FA'}{r.rostered ? ' · rostered' : ''}</span></span>
                <span className="flex items-center gap-2"><TagBadge tag={r.tag} /><span className="w-14 text-right tabular-nums text-sm">{r.value}</span></span>
              </li>
            ))}
          </ol>
        )}
      </section>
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
