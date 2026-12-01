import Link from 'next/link';
import { Suspense } from 'react';
import QuadrantChart, { type ChartPoint } from '@/components/QuadrantChart';
import { AppShell, Loading, Notice, TagBadge, btn } from '@/components/ui';
import { applyOverride, formatKey, normalizeFormat, DEFAULT_FORMATS } from '@/lib/format';
import { loadScoredFormats, loadScores } from '@/lib/explorer/data';
import { explain, filterRows, formatLabel, parseQuery, POSITIONS, tagCounts, VIEWS } from '@/lib/explorer/logic';
import { resolveFormatId } from '@/lib/leagues/sync';
import { userClient } from '@/lib/supabase/server';

type SP = Promise<Record<string, string | undefined>>;
const MAX_ROWS = 150;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const pct = (n: number | null | undefined) => (n == null ? '—' : String(Math.round(n)));
const fmt1 = (n: number | null | undefined) => (n == null ? '—' : n.toFixed(1));

async function Content({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const query = parseQuery(sp);

  // Optional sign-in: the explorer is public; signed-in users also get their leagues.
  let email: string | null = null;
  let leagues: Array<{ id: string; name: string; detected_format: any; format_override: any }> = [];
  let db: Awaited<ReturnType<typeof userClient>> | null = null;
  try {
    db = await userClient();
    const { data } = await db.auth.getUser();
    if (data.user) {
      email = data.user.email ?? '';
      const r = await db.from('leagues').select('id,name,detected_format,format_override').order('created_at');
      leagues = r.data ?? [];
    }
  } catch {
    /* signed out, or auth env missing: stay public */
  }

  const formats = await loadScoredFormats();
  if (formats.length === 0) {
    return (
      <AppShell email={email}>
        <Notice kind="info">No scores have been computed yet. Run the sync, then reload.</Notice>
      </AppShell>
    );
  }

  const league = sp.league && UUID.test(sp.league) ? leagues.find((l) => l.id === sp.league) ?? null : null;
  let leagueFormatId: number | null = null;
  const mineIds = new Set<string>();
  if (league && db) {
    leagueFormatId = await resolveFormatId(db, applyOverride(normalizeFormat(league.detected_format), league.format_override));
    const { data } = await db.from('league_rosters').select('player_ids,reserve_ids,taxi_ids').eq('league_id', league.id).eq('is_mine', true).maybeSingle();
    for (const id of [...(data?.player_ids ?? []), ...(data?.reserve_ids ?? []), ...(data?.taxi_ids ?? [])]) mineIds.add(id);
  }

  const defaultKey = formatKey(DEFAULT_FORMATS[1]);
  const chosen =
    formats.find((f) => f.id === Number(sp.f)) ??
    formats.find((f) => f.id === leagueFormatId) ??
    formats.find((f) => formatKey(f.format) === defaultKey) ??
    formats[0];

  const rows = await loadScores(chosen.id, chosen.season);

  const qs = (over: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const cur: Record<string, string | null> = {
      f: String(chosen.id), view: query.view, pos: query.pos, q: query.q || null,
      league: league?.id ?? null, mine: query.mine ? '1' : null, player: sp.player ?? null, ...over,
    };
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    return `/explore?${p}`;
  };
  const baseQuery = qs({ player: null }).replace('/explore?', '');

  const table = filterRows(rows, query, mineIds);
  const counts = tagCounts(rows.filter((r) => query.pos == null || r.position === query.pos));
  const viewCount: Record<string, number> = {
    buy: (counts.strong_buy ?? 0) + (counts.buy ?? 0),
    sell: (counts.strong_sell ?? 0) + (counts.sell ?? 0),
    core: counts.elite_core ?? 0,
    fade: counts.fade ?? 0,
    all: Object.values(counts).reduce((a, b) => a + b, 0),
  };

  const points: ChartPoint[] = rows
    .filter((r) => r.action_tag && r.value_pct != null && (query.pos == null || r.position === query.pos))
    .map((r) => ({ id: r.sleeper_id, name: r.name, pos: r.position, tag: r.action_tag!, x: r.prod_pct, y: r.value_pct! }));

  const selected = sp.player ? rows.find((r) => r.sleeper_id === sp.player) ?? null : null;
  const f = chosen.format;

  return (
    <AppShell email={email}>
      <h1 className="text-2xl font-semibold">Buy low / sell high explorer</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Production percentile against market value percentile, adjusted for players scoring above or below what their usage predicts.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {formats.map((x) => (
          <Link key={x.id} href={qs({ f: String(x.id), player: null })}
            className={`rounded-full border px-3 py-1 text-xs ${x.id === chosen.id ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-zinc-300 dark:border-zinc-700'}`}>
            {formatLabel(x.format)}
          </Link>
        ))}
      </div>

      {leagues.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-zinc-500">My league:</span>
          {leagues.map((l) => (
            <Link key={l.id} href={qs({ league: l.id, f: null, mine: '1', player: null })}
              className={`rounded-full border px-3 py-1 ${league?.id === l.id ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-zinc-300 dark:border-zinc-700'}`}>
              {l.name}
            </Link>
          ))}
          {league && (
            <>
              <Link href={qs({ mine: query.mine ? null : '1' })} className="underline">
                {query.mine ? 'Show everyone' : 'Only my players'}
              </Link>
              <Link href={qs({ league: null, mine: null })} className="text-zinc-500 underline">clear</Link>
            </>
          )}
        </div>
      )}

      {league && leagueFormatId != null && leagueFormatId !== chosen.id && (
        <div className="mt-3"><Notice kind="info">
          {leagueFormatId && formats.some((x) => x.id === leagueFormatId)
            ? `${league.name} uses a different format than the one shown.`
            : `Values for ${league.name}'s format are still loading, so a different format is shown.`}
        </Notice></div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {VIEWS.map((v) => (
          <Link key={v.id} href={qs({ view: v.id, player: null })}
            className={`rounded-md px-3 py-1.5 text-sm ${query.view === v.id ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900' : 'border border-zinc-300 dark:border-zinc-700'}`}>
            {v.label} <span className="opacity-60">{viewCount[v.id]}</span>
          </Link>
        ))}
        <span className="mx-1 text-zinc-300">|</span>
        {[null, ...POSITIONS].map((p) => (
          <Link key={p ?? 'all'} href={qs({ pos: p, player: null })}
            className={`rounded-md px-2.5 py-1.5 text-sm ${query.pos === p ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900' : 'border border-zinc-300 dark:border-zinc-700'}`}>
            {p ?? 'All'}
          </Link>
        ))}
        <form method="get" action="/explore" className="ml-auto flex gap-2">
          <input type="hidden" name="f" value={chosen.id} />
          <input type="hidden" name="view" value={query.view} />
          {query.pos && <input type="hidden" name="pos" value={query.pos} />}
          {league && <input type="hidden" name="league" value={league.id} />}
          {query.mine && <input type="hidden" name="mine" value="1" />}
          <input name="q" defaultValue={query.q} placeholder="Search player" className="w-40 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900" />
          <button className={btn}>Search</button>
        </form>
      </div>

      <div className="mt-4">
        <QuadrantChart points={points} baseQuery={baseQuery} selected={selected?.sleeper_id ?? null} />
      </div>

      {selected && (
        <section className="mt-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">
                {selected.name} {mineIds.has(selected.sleeper_id) && <span className="ml-1 rounded bg-indigo-600 px-1.5 py-0.5 align-middle text-xs font-medium text-white">Yours</span>}
              </h2>
              <p className="text-sm text-zinc-500">
                {selected.position} · {selected.team ?? 'FA'}{selected.age != null ? ` · age ${Math.round(selected.age)}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <TagBadge tag={selected.action_tag} />
              <Link href={qs({ player: null })} className="text-sm text-zinc-500 underline">Close</Link>
            </div>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
            <div><dt className="text-xs text-zinc-500">Production pct</dt><dd className="tabular-nums">{pct(selected.prod_pct)}</dd></div>
            <div><dt className="text-xs text-zinc-500">Value pct</dt><dd className="tabular-nums">{pct(selected.value_pct)}</dd></div>
            <div><dt className="text-xs text-zinc-500">Gap</dt><dd className="tabular-nums">{selected.value_gap == null ? '—' : Math.round(selected.value_gap)}</dd></div>
            <div><dt className="text-xs text-zinc-500">xFP / FP per game</dt><dd className="tabular-nums">{fmt1(selected.xfp_pg)} / {fmt1(selected.fp_pg)}</dd></div>
            <div><dt className="text-xs text-zinc-500">FC value (30d)</dt><dd className="tabular-nums">{selected.fc_value ?? '—'}{selected.fc_trend_30d != null ? ` (${selected.fc_trend_30d > 0 ? '+' : ''}${selected.fc_trend_30d})` : ''}</dd></div>
          </dl>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-zinc-700 dark:text-zinc-300">
            {explain(selected, f.is_dynasty).map((t) => <li key={t}>{t}</li>)}
          </ul>
        </section>
      )}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-zinc-500">
            <tr>
              <th className="py-1 pr-2 text-left font-normal">Player</th>
              <th className="px-2 text-left font-normal">Signal</th>
              <th className="px-2 text-right font-normal" title="Production percentile within position">Prod</th>
              <th className="px-2 text-right font-normal" title="Market value percentile within position">Value</th>
              <th className="px-2 text-right font-normal" title="Positive = undervalued by the market">Gap</th>
              <th className="hidden px-2 text-right font-normal sm:table-cell">xFP / FP</th>
              <th className="hidden pl-2 text-right font-normal sm:table-cell">FC value</th>
            </tr>
          </thead>
          <tbody>
            {table.slice(0, MAX_ROWS).map((r) => (
              <tr key={r.sleeper_id} className={`border-t border-zinc-100 dark:border-zinc-800 ${r.sleeper_id === selected?.sleeper_id ? 'bg-amber-50 dark:bg-amber-950/30' : ''}`}>
                <td className="py-2 pr-2">
                  <Link href={qs({ player: r.sleeper_id })} className="font-medium hover:underline">{r.name}</Link>
                  {mineIds.has(r.sleeper_id) && <span className="ml-1 rounded bg-indigo-600 px-1 py-0.5 text-[10px] font-medium text-white">YOURS</span>}
                  <div className="text-xs text-zinc-500">{r.position} · {r.team ?? 'FA'}{r.injury ? <span className="ml-1 text-red-600">{r.injury}</span> : null}</div>
                </td>
                <td className="px-2"><TagBadge tag={r.action_tag} /></td>
                <td className="px-2 text-right tabular-nums">{pct(r.prod_pct)}</td>
                <td className="px-2 text-right tabular-nums">{pct(r.value_pct)}</td>
                <td className={`px-2 text-right tabular-nums ${r.value_gap != null && r.value_gap >= 12 ? 'text-emerald-600' : r.value_gap != null && r.value_gap <= -12 ? 'text-red-600' : ''}`}>
                  {r.value_gap == null ? '—' : `${r.value_gap > 0 ? '+' : ''}${Math.round(r.value_gap)}`}
                </td>
                <td className="hidden px-2 text-right tabular-nums sm:table-cell">{fmt1(r.xfp_pg)} / {fmt1(r.fp_pg)}</td>
                <td className="hidden pl-2 text-right tabular-nums sm:table-cell">{r.fc_value ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {table.length === 0 && <p className="py-6 text-center text-sm text-zinc-500">No players match these filters.</p>}
        {table.length > MAX_ROWS && <p className="py-2 text-xs text-zinc-500">Showing the top {MAX_ROWS} of {table.length}. Use the position filter or search to narrow.</p>}
      </div>

      <p className="mt-4 text-xs text-zinc-500">
        {formatLabel(f)} · {chosen.season} season · {chosen.players} players scored
        {chosen.computedAt ? ` · updated ${new Date(chosen.computedAt).toUTCString()}` : ''}. Gap is positive when production outruns
        the market (buy low) and negative when the market outruns production (sell high). Players with fewer than 4 games, or no market value, are not tagged.
      </p>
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
