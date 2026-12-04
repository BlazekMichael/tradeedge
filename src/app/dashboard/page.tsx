import Link from 'next/link';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { AppShell, Loading, Notice, TagBadge, btn, btnGhost } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { loadValueHistory } from '@/lib/dashboardData';
import { buildDigest, digestHasNews, pickBaseline, shouldSnapshot, toSnapshotPlayers, type Digest, type RosterNow, type Snapshot } from '@/lib/digest';
import { applyOverride, normalizeFormat } from '@/lib/format';
import { suggestTrades } from '@/lib/trades/engine';
import { loadTradeInput } from '@/lib/trades/load';
import { offerLine } from '@/lib/trades/offer';
import { startSit } from '@/lib/trades/startsit';
import { buildProfiles } from '@/lib/trades/profile';
import { checkSaved, type SavedStatus } from '@/lib/trades/saved';
import { isPlayer, type Asset, type Strategy } from '@/lib/trades/types';
import { userClient } from '@/lib/supabase/server';

type SP = Promise<{ error?: string }>;
type Db = Awaited<ReturnType<typeof userClient>>;
type LeagueRow = { id: string; name: string; season: number; detected_format: any; format_override: any };

const STRAT: Record<Strategy, { label: string; cls: string }> = {
  contender: { label: 'Contender', cls: 'bg-emerald-100 text-emerald-900' },
  fringe: { label: 'Middle of the pack', cls: 'bg-zinc-100 text-zinc-800' },
  rebuilder: { label: 'Rebuilder', cls: 'bg-sky-100 text-sky-900' },
};

function describe(f: ReturnType<typeof normalizeFormat>) {
  const tep = f.tep === 'none' ? '' : ` · ${f.tep.toUpperCase()}`;
  return `${f.is_dynasty ? 'Dynasty' : 'Redraft'} · ${f.num_qbs === 2 ? 'Superflex/2QB' : '1QB'} · ${f.num_teams} teams · ${f.ppr === 1 ? 'PPR' : f.ppr === 0.5 ? 'Half PPR' : 'Standard'}${tep}`;
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function DigestBlock({ d, hasBaseline }: { d: Digest; hasBaseline: boolean }) {
  if (d.source === 'none' && !hasBaseline) {
    return <p className="text-base text-zinc-500">Tracking started. Come back in about a week to see what changed on your roster.</p>;
  }
  if (!digestHasNews(d)) return <p className="text-base text-zinc-500">A quiet stretch since {d.since ? day(d.since) : 'last check'}: no new flags or big value moves.</p>;
  return (
    <div className="space-y-2 text-base">
      {d.newFlags.length > 0 && (
        <div>
          <span className="pixel-badge mr-2 bg-amber-100 text-amber-900">New flags</span>
          {d.newFlags.map((f, i) => (
            <span key={f.id}>
              {i > 0 && ', '}
              <span className={f.direction === 'buy' ? 'text-emerald-600' : 'text-red-600'}>{f.name}</span> ({f.direction === 'buy' ? 'buy' : 'sell'}{f.newToRoster ? ', new to your roster' : ''})
            </span>
          ))}
        </div>
      )}
      {d.risers.length > 0 && (
        <div>
          <span className="pixel-badge mr-2 bg-emerald-600 text-white">Up</span>
          {d.risers.map((m, i) => <span key={m.id}>{i > 0 && ', '}{m.name} +{m.pct}% ({m.from} to {m.to})</span>)}
        </div>
      )}
      {d.fallers.length > 0 && (
        <div>
          <span className="pixel-badge mr-2 bg-red-600 text-white">Down</span>
          {d.fallers.map((m, i) => <span key={m.id}>{i > 0 && ', '}{m.name} {m.pct}% ({m.from} to {m.to})</span>)}
        </div>
      )}
      {d.since && <p className="text-sm text-zinc-500">Since {day(d.since)}.</p>}
    </div>
  );
}

function Top({ title, rows }: { title: string; rows: Asset[] }) {
  if (rows.length === 0) return null;
  return (
    <div>
      <h4 className="text-xs uppercase">{title}</h4>
      <ul className="mt-1 text-base">
        {rows.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-2">
            <span>{a.name} <span className="text-sm text-zinc-500">{a.position}</span></span>
            <TagBadge tag={a.tag} />
          </li>
        ))}
      </ul>
    </div>
  );
}

async function LeagueCard({ league, db }: { league: LeagueRow; db: Db }) {
  await connection();
  const now = new Date();
  const f = applyOverride(normalizeFormat(league.detected_format), league.format_override);
  const head = (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <Link href={`/leagues/${league.id}`} className="text-xl underline">{league.name}</Link>
        <div className="text-base text-zinc-500">{describe(f)} · {league.season}</div>
      </div>
    </div>
  );
  const frame = (children: React.ReactNode) => (
    <li className="border-[3px] border-ink bg-white p-4">{head}{children}</li>
  );

  let loaded: Awaited<ReturnType<typeof loadTradeInput>>;
  try {
    loaded = await loadTradeInput(db, league.id);
  } catch (e) {
    return frame(<div className="mt-3"><Notice kind="error">Could not load this league. Try refreshing it from its page.</Notice></div>);
  }
  const me = loaded?.input.teams.find((t) => t.isMine);
  if (!loaded || !me) return frame(<div className="mt-3"><Notice kind="info">Your team was not found in this league. Open it and refresh from Sleeper.</Notice></div>);
  if (!loaded.hasValues) return frame(<div className="mt-3"><Notice kind="info">Market values for this format are still loading.</Notice></div>);

  const { profiles } = buildProfiles(loaded.input);
  const mp = profiles.find((p) => p.isMine)!;
  const players = me.assets.filter(isPlayer);
  const roster: RosterNow[] = players.map((a) => ({ id: a.id, name: a.name, position: a.position, tag: a.tag, value: a.value }));

  // This week: FantasyCalc history for value moves, plus my own snapshots for flag changes.
  let history: Awaited<ReturnType<typeof loadValueHistory>> = null;
  try {
    if (loaded.formatId != null) history = await loadValueHistory(db, loaded.formatId, players.map((p) => p.id), now);
  } catch {
    history = null;
  }
  const { data: snapRows } = await db.from('roster_snapshots').select('taken_at,players').eq('league_id', league.id).order('taken_at', { ascending: false }).limit(8);
  const snaps = (snapRows ?? []) as Snapshot[];
  const baseline = pickBaseline(snaps, now);
  const digest = buildDigest(roster, baseline, history);
  if (shouldSnapshot(snaps[0]?.taken_at ?? null, now)) {
    try {
      const { data: u } = await db.auth.getUser();
      if (u.user) {
        await db.from('roster_snapshots').insert({ league_id: league.id, user_id: u.user.id, players: toSnapshotPlayers(roster) });
        await db.from('roster_snapshots').delete().eq('league_id', league.id).lt('taken_at', new Date(now.getTime() - 60 * 86_400_000).toISOString());
      }
    } catch {
      /* the digest still shows; the snapshot is retried on the next visit */
    }
  }

  const buys = players.filter((a) => a.tag === 'strong_buy' || a.tag === 'buy').sort((a, b) => (b.gap ?? 0) - (a.gap ?? 0)).slice(0, 3);
  const sells = players.filter((a) => a.tag === 'strong_sell' || a.tag === 'sell').sort((a, b) => (a.gap ?? 0) - (b.gap ?? 0)).slice(0, 3);

  const { data: saved } = await db.from('saved_trades').select('give_ids,get_ids,value_delta_pct,status,snapshot,partner_roster_id').eq('league_id', league.id).in('status', ['idea', 'proposed']);
  const myById = new Map(me.assets.map((a) => [a.id, a]));
  const teamById = new Map(loaded.input.teams.map((t) => [t.rosterId, new Map(t.assets.map((a) => [a.id, a]))]));
  let stale = 0;
  for (const t of saved ?? []) {
    const v = checkSaved(
      { give_ids: t.give_ids as string[], get_ids: t.get_ids as string[], value_delta_pct: t.value_delta_pct == null ? null : Number(t.value_delta_pct), status: t.status as SavedStatus, snapshot: (t.snapshot as any) ?? null },
      myById,
      teamById.get(t.partner_roster_id) ?? null,
      (x) => loaded!.nameById.get(x) ?? x,
    );
    if (v.state !== 'valid') stale++;
  }
  const open = saved?.length ?? 0;
  const n = loaded.input.teams.length;
  const hurt = startSit(me.assets, loaded.input.slots).injured.slice(0, 4);
  let best: ReturnType<typeof suggestTrades>['suggestions'][number] | null = null;
  try {
    best = suggestTrades(loaded.input).suggestions[0] ?? null;
  } catch {
    best = null;
  }

  return frame(
    <>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-base">
        <span className={`pixel-badge ${STRAT[mp.strategy].cls}`}>{STRAT[mp.strategy].label}</span>
        <span>Lineup rank #{mp.rank} of {n}</span>
        {loaded.picksNote == null && f.is_dynasty && loaded.pickCount > 0 && <span className="text-zinc-500">· {me.assets.filter((a) => !isPlayer(a)).length} picks</span>}
      </div>

      <div className="mt-3 border-[3px] border-ink bg-[#fff1e8] p-3">
        <h3 className="mb-2 text-xs uppercase">This week</h3>
        <DigestBlock d={digest} hasBaseline={baseline != null} />
      </div>

      {(buys.length > 0 || sells.length > 0) && (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <Top title="Buy-low on your roster" rows={buys} />
          <Top title="Sell-high on your roster" rows={sells} />
        </div>
      )}

      {hurt.length > 0 && (
        <div className="mt-3 border-[3px] border-ink bg-[#ffe9a8] p-3 text-base">
          <h3 className="mb-1 text-xs uppercase">Injury report</h3>
          {hurt.map((h, i) => <span key={h.asset.id}>{i > 0 && ', '}{h.asset.name} <span className={h.out ? 'text-red-600' : 'text-amber-700'}>({h.note})</span></span>)}
          {' '}<Link href={`/leagues/${league.id}/lineup`} className="text-sm underline">Set lineup</Link>
        </div>
      )}

      {best && (
        <div className="mt-3 border-[3px] border-ink bg-[#c2f0c2] p-3">
          <h3 className="mb-1 text-xs uppercase">Best offer to make</h3>
          <p className="text-base">{offerLine(best)}</p>
          <Link href={`/leagues/${league.id}/trades`} className="text-sm underline">See why and the other ideas</Link>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-base">
          {open === 0 ? 'No open saved ideas.' : `${open} open saved idea${open === 1 ? '' : 's'}`}
          {stale > 0 && <span className="pixel-badge ml-2 bg-amber-100 text-amber-900">{stale} need a look</span>}
        </span>
        <span className="flex gap-2">
          <Link href={`/leagues/${league.id}/trades`} className={btn}>Trades</Link>
          <Link href={`/leagues/${league.id}/waivers`} className={btnGhost}>Waivers</Link>
        </span>
      </div>
    </>,
  );
}

async function Content({ searchParams }: { searchParams: SP }) {
  const [{ supabase, user }, sp] = await Promise.all([requireUser(), searchParams]);
  const { data: leagues, error } = await supabase
    .from('leagues')
    .select('id,name,season,detected_format,format_override,last_synced_at')
    .order('created_at', { ascending: true });

  return (
    <AppShell email={user.email ?? ''}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1>Your leagues</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/achievements" className={btnGhost}>Trophy case</Link>
          <Link href="/leagues/link" className={btn}>Link a Sleeper league</Link>
        </div>
      </div>
      {(sp.error || error) && <Notice kind="error">{sp.error ?? error?.message}</Notice>}
      {!leagues || leagues.length === 0 ? (
        <div className="border-[3px] border-dashed border-ink bg-white p-10 text-center text-sm text-zinc-500">
          No leagues yet. Link your Sleeper account to get started.
        </div>
      ) : (
        <ul className="space-y-4">
          {leagues.map((l) => (
            <Suspense key={l.id} fallback={<li className="border-[3px] border-ink bg-white p-4"><Loading /></li>}>
              <LeagueCard league={l} db={supabase} />
            </Suspense>
          ))}
        </ul>
      )}
    </AppShell>
  );
}

export default function Page({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<Loading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
