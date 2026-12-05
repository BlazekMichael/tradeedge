import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import ValueChart from '@/components/ValueChart';
import { AppShell, Loading, Notice, TagBadge, btnGhost } from '@/components/ui';
import { formatKey, DEFAULT_FORMATS } from '@/lib/format';
import { loadScoredFormats } from '@/lib/explorer/data';
import { formatLabel, explain } from '@/lib/explorer/logic';
import { teamLabel } from '@/lib/leagues/names';
import { loadContexts } from '@/lib/context/load';
import { loadPlayerProfile } from '@/lib/players/data';
import { adminClient } from '@/lib/supabase/admin';
import { summarizeValues, weekSummary } from '@/lib/players/series';
import { userClient } from '@/lib/supabase/server';

type SP = Promise<Record<string, string | undefined>>;
const ID = /^[0-9A-Za-z_-]{1,20}$/;
const n0 = (n: number | null | undefined) => (n == null ? '—' : String(Math.round(n)));
const n1 = (n: number | null | undefined) => (n == null ? '—' : n.toFixed(1));

async function Outlook({ id, p, dynasty }: { id: string; p: { position: string | null; team: string | null; injury: string | null; gsisId: string | null }; dynasty: boolean }) {
  let c: Awaited<ReturnType<typeof loadContexts>> extends Map<string, infer V> ? V | undefined : never;
  try {
    c = (await loadContexts(adminClient(), [{ sleeper_id: id, gsis_id: p.gsisId, position: p.position ?? 'WR', team: p.team, injury: p.injury }], dynasty)).get(id);
  } catch {
    return null;
  }
  if (!c) return null;
  const pct = (x: number) => `${x >= 0 ? '+' : ''}${Math.round((x - 1) * 100)}%`;
  return (
    <section className="mt-4 border-[3px] border-ink bg-white p-4">
      <h2 className="text-sm">Context</h2>
      <p className="mt-2 text-base">
        Value adjustment for role, injury and schedule: <span className="font-medium">{pct(c.mult)}</span>
        {c.opp ? <> · next opponent {c.opp}{c.oppRatio != null ? ` (${c.oppRatio >= 1 ? 'allows' : 'holds'} ${Math.abs(Math.round((c.oppRatio - 1) * 100))}% ${c.oppRatio >= 1 ? 'more' : 'less'} than average)` : ''}</> : null}
      </p>
      {c.notes.length > 0 ? (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-base">{c.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      ) : (
        <p className="mt-2 text-base text-zinc-500">Nothing unusual: steady role, no injury listed, average schedule.</p>
      )}
    </section>
  );
}

async function YourLeagues({ id }: { id: string }) {
  let db: Awaited<ReturnType<typeof userClient>>;
  try {
    db = await userClient();
    const { data } = await db.auth.getUser();
    if (!data.user) return null;
  } catch {
    return null;
  }
  const { data, error } = await db
    .from('league_rosters')
    .select('sleeper_roster_id,owner_sleeper_id,owner_name,team_name,is_mine,league_id,leagues(id,name)')
    .or(`player_ids.cs.{${id}},reserve_ids.cs.{${id}},taxi_ids.cs.{${id}}`);
  if (error) return <Notice kind="error">Could not check your leagues.</Notice>;
  const rows = (data ?? []) as any[];
  const total = await db.from('leagues').select('id', { count: 'exact', head: true });
  const none = (total.count ?? 0) - rows.length;
  return (
    <section className="mt-4 border-[3px] border-ink bg-white p-4">
      <h2 className="text-sm">In your leagues</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-base text-zinc-500">{(total.count ?? 0) === 0 ? 'Link a Sleeper league to see where this player is rostered.' : 'Rostered on no team in your leagues. Check waivers.'}</p>
      ) : (
        <ul className="mt-2 space-y-2 text-base">
          {rows.map((r) => {
            const lg = Array.isArray(r.leagues) ? r.leagues[0] : r.leagues;
            return (
              <li key={`${r.league_id}-${r.sleeper_roster_id}`} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <Link href={`/leagues/${r.league_id}`} className="underline">{lg?.name ?? 'League'}</Link>{' · '}
                  {r.is_mine ? <span className="pixel-badge bg-indigo-600 text-white">Your team</span> : teamLabel(r)}
                </span>
                {!r.is_mine && <Link href={`/leagues/${r.league_id}/trades?target=${id}`} className={btnGhost}>Find a trade</Link>}
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 0 && none > 0 && <p className="mt-2 text-sm text-zinc-500">Not rostered in {none} of your other league{none === 1 ? '' : 's'}.</p>}
    </section>
  );
}

async function Content({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!ID.test(id)) notFound();

  let email: string | null = null;
  try {
    const { data } = await (await userClient()).auth.getUser();
    email = data.user?.email ?? null;
  } catch {
    /* signed out */
  }

  const formats = await loadScoredFormats();
  if (formats.length === 0) return <AppShell email={email}><Notice kind="info">No scores have been computed yet.</Notice></AppShell>;
  const defaultKey = formatKey(DEFAULT_FORMATS[1]);
  const f = formats.find((x) => x.id === Number(sp.f)) ?? formats.find((x) => formatKey(x.format) === defaultKey) ?? formats[0];

  const p = await loadPlayerProfile(id, f.id);
  if (!p) notFound();

  const vs = summarizeValues(p.history);
  const ws = weekSummary(p.weeks);
  const s = p.score;
  const row = s && p.position ? {
    sleeper_id: id, name: p.name, position: p.position as any, team: p.team, age: p.age, injury: p.injury,
    prod_pct: s.prodPct ?? 0, value_pct: s.valuePct, value_gap: s.gap, overperf_z: null, action_tag: s.tag as any, quadrant: null as any,
    fc_value: s.fcValue, fc_trend_30d: s.trend30, xfp_pg: s.xfpPg, fp_pg: s.fpPg, games: s.games, flags: s.flags,
  } : null;

  return (
    <AppShell email={email}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1>{p.name}</h1>
          <p className="text-base text-zinc-500">
            {p.position ?? '—'} · {p.team ?? 'FA'}{p.age != null ? ` · age ${Math.round(p.age)}` : ''}{p.yearsExp === 0 ? ' · rookie' : ''}{p.injury ? ` · ${p.injury}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-3"><TagBadge tag={s?.tag} /><Link href="/explore" className="text-sm underline">Back to explorer</Link></div>
      </div>

      <nav className="mt-3 flex flex-wrap gap-2" aria-label="Scoring format">
        {formats.map((x) => (
          <Link key={x.id} href={`/players/${id}?f=${x.id}`} className="pixel-pill" data-active={x.id === f.id ? 'true' : undefined}>{formatLabel(x.format)}</Link>
        ))}
      </nav>

      {!s ? (
        <div className="mt-4"><Notice kind="info">No score for this player in this format yet. They may not have enough games or a market value.</Notice></div>
      ) : (
        <section className="mt-4 border-[3px] border-ink bg-white p-4">
          <dl className="grid grid-cols-2 gap-3 text-base sm:grid-cols-5">
            <div><dt className="text-xs text-zinc-500">Production pct</dt><dd className="tabular-nums">{n0(s.prodPct)}</dd></div>
            <div><dt className="text-xs text-zinc-500">Value pct</dt><dd className="tabular-nums">{n0(s.valuePct)}</dd></div>
            <div><dt className="text-xs text-zinc-500">Gap</dt><dd className="tabular-nums">{n0(s.gap)}</dd></div>
            <div><dt className="text-xs text-zinc-500">xFP / FP per game</dt><dd className="tabular-nums">{n1(s.xfpPg)} / {n1(s.fpPg)}</dd></div>
            <div><dt className="text-xs text-zinc-500">FC value</dt><dd className="tabular-nums">{n0(s.fcValue)}</dd></div>
          </dl>
          {row && <ul className="mt-3 list-disc space-y-1 pl-5 text-base">{explain(row, f.format.is_dynasty).map((t) => <li key={t}>{t}</li>)}</ul>}
        </section>
      )}

      <section className="mt-4">
        <h2 className="mb-2 text-sm">Market value over time</h2>
        {p.history.length < 2 ? (
          <Notice kind="info">Not enough history yet. A new point is added each time values refresh.</Notice>
        ) : (
          <>
            <ValueChart points={p.history} />
            {vs && (
              <p className="mt-2 text-base">
                Now {vs.latest}, high {vs.high}, low {vs.low}
                {vs.change != null && <> · {vs.change >= 0 ? '+' : ''}{vs.change}{vs.changePct != null ? ` (${vs.changePct >= 0 ? '+' : ''}${vs.changePct}%)` : ''} over about 30 days</>}
              </p>
            )}
          </>
        )}
      </section>

      <section className="mt-4 border-[3px] border-ink bg-white p-4">
        <h2 className="text-sm">{p.weeksSeason ? `${p.weeksSeason} game log` : 'Game log'}</h2>
        {p.weeks.length === 0 ? (
          <p className="mt-2 text-base text-zinc-500">No weekly stats on file.</p>
        ) : (
          <>
            <p className="mt-1 text-base text-zinc-500">{ws.games} games · {n1(ws.fp)} points per game · {n1(ws.xfp)} expected{ws.over != null ? ` (${ws.over >= 0 ? '+' : ''}${ws.over.toFixed(1)})` : ''}</p>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-base">
                <thead><tr className="text-xs uppercase"><th className="pr-3">Wk</th><th className="pr-3">FP</th><th className="pr-3">xFP</th><th className="pr-3">Tgt</th><th className="pr-3">Car</th><th>Snap</th></tr></thead>
                <tbody>
                  {p.weeks.map((w) => (
                    <tr key={w.week} className="border-t border-zinc-300">
                      <td className="pr-3">{w.week}</td><td className="pr-3 tabular-nums">{n1(w.fp)}</td><td className="pr-3 tabular-nums">{n1(w.xfp)}</td>
                      <td className="pr-3 tabular-nums">{n0(w.targets)}</td><td className="pr-3 tabular-nums">{n0(w.carries)}</td><td className="tabular-nums">{w.snapPct == null ? '—' : `${Math.round(w.snapPct * 100)}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <Suspense fallback={null}><Outlook id={id} p={{ position: p.position, team: p.team, injury: p.injury, gsisId: p.gsisId }} dynasty={f.format.is_dynasty} /></Suspense>
      <Suspense fallback={<Loading />}><YourLeagues id={id} /></Suspense>
    </AppShell>
  );
}

export default function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}
