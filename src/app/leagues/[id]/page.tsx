import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AppShell, Loading, Notice, TagBadge, btn, btnGhost, input } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { deleteLeague, refreshLeague, saveFormat } from '@/lib/leagues/actions';
import { getLeagueView, type RosterPlayer, type Slot } from '@/lib/leagues/queries';
import type { LeagueFormat } from '@/lib/types';

// Refresh / format changes also fetch FantasyCalc values and recompute scores in the background.
export const maxDuration = 60;

type Params = Promise<{ id: string }>;
type SP = Promise<{ error?: string }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLOT_TITLE: Record<Slot, string> = { starter: 'Starters', bench: 'Bench', reserve: 'Injured reserve', taxi: 'Taxi squad' };
const fmt1 = (n: number | null | undefined) => (n == null ? '—' : n.toFixed(1));
const pct = (n: number | null | undefined) => (n == null ? '—' : String(Math.round(n)));

function PlayerRows({ rows, dynasty }: { rows: RosterPlayer[]; dynasty: boolean }) {
  return (
    <tbody>
      {rows.map((p) => {
        const s = p.score;
        const gap = s?.value_gap;
        return (
          <tr key={p.sleeper_id} className="border-t border-zinc-100">
            <td className="py-2 pr-2">
              <div className="font-medium">{p.name}</div>
              <div className="text-xs text-zinc-500">
                {p.position ?? '?'} · {p.team ?? 'FA'}
                {dynasty && p.age != null ? ` · ${p.age.toFixed(0)}y` : ''}
                {p.injury ? <span className="ml-1 text-red-600">{p.injury}</span> : null}
              </div>
            </td>
            <td className="px-2"><TagBadge tag={s?.action_tag} /></td>
            <td className="px-2 text-right tabular-nums">{pct(s?.prod_pct)}</td>
            <td className="px-2 text-right tabular-nums">{pct(s?.value_pct)}</td>
            <td className={`px-2 text-right tabular-nums ${gap != null && gap >= 12 ? 'text-emerald-600' : gap != null && gap <= -12 ? 'text-red-600' : ''}`}>
              {gap == null ? '—' : `${gap > 0 ? '+' : ''}${Math.round(gap)}`}
            </td>
            <td className="hidden px-2 text-right tabular-nums sm:table-cell">{fmt1(s?.xfp_pg)} / {fmt1(s?.fp_pg)}</td>
            <td className="hidden px-2 text-right tabular-nums sm:table-cell">{s?.fc_value ?? '—'}</td>
            <td className="hidden pl-2 text-xs text-zinc-500 md:table-cell">
              {s?.flags?.length ? s.flags.map((f) => f.replace('_', ' ')).join(', ') : ''}
            </td>
          </tr>
        );
      })}
    </tbody>
  );
}

function Select(props: { name: string; current: string | undefined; options: Array<[string, string]> }) {
  return (
    <select className={input} name={props.name} defaultValue={props.current ?? 'auto'}>
      <option value="auto">Auto (from Sleeper)</option>
      {props.options.map(([v, l]) => (
        <option key={v} value={v}>{l}</option>
      ))}
    </select>
  );
}

function FormatForm({ id, override }: { id: string; override: Partial<LeagueFormat> | null }) {
  const o = override ?? {};
  return (
    <details className="mt-6 border-[3px] border-ink bg-white p-4">
      <summary className="cursor-pointer text-sm font-medium">League format settings</summary>
      <p className="mt-2 text-xs text-zinc-500">
        TradeEdge reads these from Sleeper. Override anything it got wrong, for example TE premium.
        Values use FantasyCalc's supported options, so unusual settings are rounded to the nearest one.
      </p>
      <form action={saveFormat} className="mt-3 grid gap-3 sm:grid-cols-3">
        <input type="hidden" name="id" value={id} />
        <label className="text-xs">Type
          <Select name="is_dynasty" current={o.is_dynasty == null ? undefined : o.is_dynasty ? 'dynasty' : 'redraft'} options={[['redraft', 'Redraft'], ['dynasty', 'Dynasty']]} />
        </label>
        <label className="text-xs">QBs
          <Select name="num_qbs" current={o.num_qbs?.toString()} options={[['1', '1 QB'], ['2', 'Superflex / 2 QB']]} />
        </label>
        <label className="text-xs">Teams
          <Select name="num_teams" current={o.num_teams?.toString()} options={[['8', '8'], ['10', '10'], ['12', '12'], ['14', '14']]} />
        </label>
        <label className="text-xs">Scoring
          <Select name="ppr" current={o.ppr?.toString()} options={[['0', 'Standard'], ['0.5', 'Half PPR'], ['1', 'Full PPR']]} />
        </label>
        <label className="text-xs">TE premium
          <Select name="tep" current={o.tep} options={[['none', 'None'], ['te+', 'TE+ (0.5/rec)'], ['te++', 'TE++ (1.0/rec)']]} />
        </label>
        <div className="flex items-end"><button className={btn}>Save format</button></div>
      </form>
    </details>
  );
}

async function Content({ params, searchParams }: { params: Params; searchParams: SP }) {
  const [{ supabase, user }, { id }, sp] = await Promise.all([requireUser(), params, searchParams]);
  if (!UUID.test(id)) notFound();
  const view = await getLeagueView(supabase, id);
  if (!view) notFound();

  const f = view.format;
  const groups = (['starter', 'bench', 'reserve', 'taxi'] as Slot[])
    .map((s) => ({ slot: s, rows: view.players.filter((p) => p.slot === s) }))
    .filter((g) => g.rows.length > 0);

  return (
    <AppShell email={user.email ?? ''}>
      <div className="mb-1 text-sm"><Link href="/dashboard" className="text-zinc-500 underline">All leagues</Link></div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1>{view.league.name}</h1>
          <p className="text-sm text-zinc-500">
            {view.teamName ? `${view.teamName}${view.record ? ` (${view.record})` : ''} · ` : ''}
            {f.is_dynasty ? 'Dynasty' : 'Redraft'} · {f.num_qbs === 2 ? 'Superflex' : '1QB'} · {f.num_teams} teams ·{' '}
            {f.ppr === 1 ? 'PPR' : f.ppr === 0.5 ? 'Half PPR' : 'Standard'}{f.tep !== 'none' ? ` · ${f.tep.toUpperCase()}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/leagues/${id}/trades`} className={btn}>Find trades</Link>
          <Link href={`/leagues/${id}/waivers`} className={btn}>Waivers</Link>
          <Link href={`/leagues/${id}/block`} className={btn}>Trade block</Link>
          <Link href={`/leagues/${id}/offers`} className={btn}>Offer check</Link>
          <Link href={`/leagues/${id}/lineup`} className={btn}>Start / sit</Link>
          <Link href={`/leagues/${id}/teams`} className={btn}>League mates</Link>
          <Link href={`/leagues/${id}/history`} className={btn}>History</Link>
          <Link href={`/leagues/${id}/outlook`} className={btn}>Playoff outlook</Link>
          <Link href={`/leagues/${id}/rookies`} className={btn}>Rookies</Link>
          <form action={refreshLeague}><input type="hidden" name="id" value={id} /><button className={btnGhost}>Refresh from Sleeper</button></form>
          <form action={deleteLeague}><input type="hidden" name="id" value={id} /><button className={btnGhost}>Unlink</button></form>
        </div>
      </div>

      <div className="mb-4 space-y-2">
        {sp.error && <Notice kind="error">{sp.error}</Notice>}
        {view.players.length === 0 && <Notice kind="info">No roster found for your team. Try refreshing from Sleeper.</Notice>}
        {view.players.length > 0 && !view.hasScores && (
          <Notice kind="info">
            Values for this format are still loading. This can take a few minutes on first link; refresh the page shortly.
            (FantasyCalc is fetched at most once every 3 hours per format.)
          </Notice>
        )}
      </div>

      {groups.map((g) => (
        <section key={g.slot} className="mb-6">
          <h2 className="mb-1 text-ink">{SLOT_TITLE[g.slot]}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-zinc-500">
                <tr>
                  <th className="py-1 pr-2 text-left font-normal">Player</th>
                  <th className="px-2 text-left font-normal">Signal</th>
                  <th className="px-2 text-right font-normal" title="Production percentile within position">Prod</th>
                  <th className="px-2 text-right font-normal" title="Market value percentile within position">Value</th>
                  <th className="px-2 text-right font-normal" title="Production minus value, adjusted for over/under-performance. Positive = undervalued.">Gap</th>
                  <th className="hidden px-2 text-right font-normal sm:table-cell" title="Expected / actual fantasy points per game">xFP / FP</th>
                  <th className="hidden px-2 text-right font-normal sm:table-cell">FC value</th>
                  <th className="hidden pl-2 text-left font-normal md:table-cell">Notes</th>
                </tr>
              </thead>
              <PlayerRows rows={g.rows} dynasty={f.is_dynasty} />
            </table>
          </div>
        </section>
      ))}

      {view.picks.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2 text-ink">Draft picks</h2>
          <div className="flex flex-wrap gap-2 text-sm">
            {view.picks.map((p) => (
              <span key={`${p.season}-${p.round}-${p.original_roster_id}`} className="rounded border border-zinc-200 px-2 py-1">
                {p.season} R{p.round}{p.own ? '' : ` (from team ${p.original_roster_id})`}
              </span>
            ))}
          </div>
        </section>
      )}

      <p className="text-xs text-zinc-500">
        Prod and Value are percentiles within position. Gap is positive when production outruns the market (buy low)
        and negative when the market outruns production (sell high).
        {view.scoresSeason ? ` Stats: ${view.scoresSeason} season.` : ''}
        {view.league.last_synced_at ? ` Synced ${new Date(view.league.last_synced_at).toUTCString()}.` : ''}
      </p>

      <FormatForm id={id} override={view.league.format_override} />
    </AppShell>
  );
}

export default function Page({ params, searchParams }: { params: Params; searchParams: SP }) {
  return (
    <Suspense fallback={<Loading />}>
      <Content params={params} searchParams={searchParams} />
    </Suspense>
  );
}
