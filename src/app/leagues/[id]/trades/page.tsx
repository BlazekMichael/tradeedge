import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AppShell, Loading, Notice, TagBadge, btn, btnGhost, input } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { suggestTrades } from '@/lib/trades/engine';
import { deleteSavedTrade, saveTrade, setStrategy, setTradeStatus } from '@/lib/trades/actions';
import { findTradesForTarget } from '@/lib/trades/target';
import ShareCard from '@/components/ShareCard';
import Touchdown from '@/components/Touchdown';
import { toCardData } from '@/components/share/data';
import { checkSaved, STATUS_LABEL, STATUSES, type SavedStatus } from '@/lib/trades/saved';
import { loadTradeInput } from '@/lib/trades/load';
import type { Asset, Strategy, Suggestion, TeamProfile } from '@/lib/trades/types';

type Params = Promise<{ id: string }>;
type SP = Promise<{ error?: string; target?: string; celebrate?: string }>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LABEL: Record<Strategy, string> = { contender: 'Contender', fringe: 'Middle of the pack', rebuilder: 'Rebuilder' };
const STRAT_CLS: Record<Strategy, string> = {
  contender: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100',
  fringe: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200',
  rebuilder: 'bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100',
};

function StrategyBadge({ s }: { s: Strategy }) {
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${STRAT_CLS[s]}`}>{LABEL[s]}</span>;
}

function AssetLine({ a }: { a: Asset }) {
  return (
    <li className="flex items-center justify-between gap-2 py-1">
      <div>
        <span className="font-medium">{a.name}</span>
        <span className="ml-2 text-xs text-zinc-500">
          {a.position === 'PICK' ? (
            <>Draft pick · est. {a.pick ? `${a.pick.round}.${String(a.pick.slot).padStart(2, '0')}` : ''}</>
          ) : (
            <>
              {a.position} · {a.team ?? 'FA'}
              {a.age != null ? ` · ${Math.round(a.age)}y` : ''}
              {a.injury ? <span className="ml-1 text-red-600">{a.injury}</span> : null}
            </>
          )}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <TagBadge tag={a.tag} />
        <span className="w-14 text-right text-xs tabular-nums text-zinc-500">{a.value || '—'}</span>
      </div>
    </li>
  );
}

function SuggestionCard({ s, leagueId }: { s: Suggestion; leagueId: string }) {
  const rationale = JSON.stringify({ for_you: s.forYou, for_them: s.forThem });
  return (
    <article className="border-[3px] border-ink bg-white p-4">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3>Trade with {s.partnerName}</h3>
          <StrategyBadge s={s.partnerStrategy} />
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900 dark:text-amber-100">
            {s.kind === 'value' ? 'Buy low / sell high' : s.kind === 'target' ? 'Your target' : 'Fills a need'}
          </span>
        </div>
        <span className="text-xs text-zinc-500" title="Market value you receive compared with what you give, after a discount for multi-player packages">
          Market {s.deltaPct > 0 ? '+' : ''}{s.deltaPct.toFixed(1)}%
        </span>
      </header>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-red-600">You give</h4>
          <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">{s.give.map((a) => <AssetLine key={a.id} a={a} />)}</ul>
        </div>
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-emerald-600">You get</h4>
          <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">{s.get.map((a) => <AssetLine key={a.id} a={a} />)}</ul>
        </div>
      </div>
      <div className="mt-3 grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Why it works for you</h4>
          <ul className="list-disc space-y-1 pl-5 text-zinc-700 dark:text-zinc-300">{s.forYou.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
        <div>
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Why they might say yes</h4>
          <ul className="list-disc space-y-1 pl-5 text-zinc-700 dark:text-zinc-300">{s.forThem.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </div>
      {(s.myDrops.length > 0 || s.theirDrops.length > 0) && (
        <p className="mt-3 text-sm">
          <span className="pixel-badge mr-2 bg-amber-100 text-amber-900">Roster spots</span>
          {s.myDrops.length > 0 && <>You release {s.myDrops.map((a) => a.name).join(', ')}. </>}
          {s.theirDrops.length > 0 && <>They release {s.theirDrops.map((a) => a.name).join(', ')}.</>}
        </p>
      )}
      <form action={saveTrade} className="mt-3">
        <input type="hidden" name="league_id" value={leagueId} />
        <input type="hidden" name="partner_roster_id" value={s.partnerRosterId} />
        <input type="hidden" name="give_ids" value={s.give.map((a) => a.id).join(',')} />
        <input type="hidden" name="get_ids" value={s.get.map((a) => a.id).join(',')} />
        <input type="hidden" name="delta_pct" value={s.deltaPct} />
        <input type="hidden" name="rationale" value={rationale} />
        <button className={btnGhost}>Save this idea</button>
      </form>
      <ShareCard data={toCardData(s)} />
    </article>
  );
}

function ProfileTable({ profiles }: { profiles: TeamProfile[] }) {
  const sorted = [...profiles].sort((a, b) => a.rank - b.rank);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-zinc-500">
          <tr>
            <th className="py-1 pr-2 text-left font-normal">#</th>
            <th className="px-2 text-left font-normal">Team</th>
            <th className="px-2 text-left font-normal">Outlook</th>
            <th className="px-2 text-left font-normal">Needs</th>
            <th className="px-2 text-left font-normal">Spare depth</th>
            <th className="hidden pl-2 text-right font-normal sm:table-cell">Lineup value</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((p) => (
            <tr key={p.rosterId} className={`border-t border-zinc-100 ${p.isMine ? 'bg-indigo-50 dark:bg-indigo-950/30' : ''}`}>
              <td className="py-2 pr-2 tabular-nums">{p.rank}</td>
              <td className="px-2 font-medium">{p.name}{p.isMine ? ' (you)' : ''}</td>
              <td className="px-2"><StrategyBadge s={p.strategy} /></td>
              <td className="px-2">{p.needs.join(', ') || '—'}</td>
              <td className="px-2">{p.surplus.join(', ') || '—'}</td>
              <td className="hidden pl-2 text-right tabular-nums sm:table-cell">{Math.round(p.lineupValue).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Content({ params, searchParams }: { params: Params; searchParams: SP }) {
  const [{ supabase, user }, { id }, sp] = await Promise.all([requireUser(), params, searchParams]);
  if (!UUID.test(id)) notFound();
  const loaded = await loadTradeInput(supabase, id);
  if (!loaded) notFound();

  const me = loaded.input.teams.find((t) => t.isMine);
  const ready = loaded.hasValues && !!me && loaded.input.teams.length >= 2;
  const result = ready ? suggestTrades(loaded.input) : null;
  const myProfile = result?.profiles.find((p) => p.isMine) ?? null;

  // "Find a trade for this player": only runs when a target is chosen.
  const targetId = sp.target && /^[0-9A-Za-z]{1,20}$/.test(sp.target) ? sp.target : null;
  const found = ready && targetId ? findTradesForTarget(loaded.input, targetId) : null;
  const targetOptions = ready
    ? loaded.input.teams
        .filter((t) => !t.isMine)
        .flatMap((t) => t.assets.filter((a) => a.position !== 'PICK' && a.value > 0).map((a) => ({ a, owner: t.name })))
        .sort((x, y) => y.a.value - x.a.value)
        .slice(0, 120)
    : [];

  const { data: saved } = await supabase
    .from('saved_trades')
    .select('id,partner_roster_id,give_ids,get_ids,value_delta_pct,rationale,created_at,status,status_updated_at,snapshot')
    .eq('league_id', id)
    .order('created_at', { ascending: false });
  const teamName = new Map(loaded.input.teams.map((t) => [t.rosterId, t.name]));
  const nm = (x: string) => loaded.nameById.get(x) ?? `Player ${x}`;
  const teamById = new Map(loaded.input.teams.map((t) => [t.rosterId, new Map(t.assets.map((a) => [a.id, a]))]));
  const myAssets = me ? new Map(me.assets.map((a) => [a.id, a])) : new Map();

  return (
    <AppShell email={user.email ?? ''}>
      {sp.celebrate === 'saved' && <Touchdown sub="Idea saved to your playbook" />}
      {sp.celebrate === 'accepted' && <Touchdown title="TRADE ACCEPTED!" sub="Nice deal, coach" />}
      <div className="mb-1 text-sm"><Link href={`/leagues/${id}`} className="text-zinc-500 underline">Back to {loaded.leagueName}</Link></div>
      <h1>Trade ideas</h1>
      <p className="mt-1 text-sm text-zinc-500">{loaded.formatLabel}</p>

      <div className="mt-4 space-y-2">
        {sp.error && <Notice kind="error">{sp.error}</Notice>}
        {!loaded.hasValues && <Notice kind="info">Market values for this format are still loading, so trade ideas are not available yet. Check back in a few minutes.</Notice>}
        {loaded.hasValues && !me && <Notice kind="info">Your team was not found in this league. Refresh the league from its page.</Notice>}
        {loaded.picksNote && <Notice kind="info">{loaded.picksNote}</Notice>}
        {loaded.input.teams.length < 2 && <Notice kind="info">This league has only one team stored, so there is nobody to trade with.</Notice>}
      </div>

      {result && myProfile && (
        <>
          <section className="mt-6">
            <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-ink">How teams line up</h2>
              <form action={setStrategy} className="flex items-end gap-2 text-xs">
                <input type="hidden" name="league_id" value={id} />
                <label>Your outlook
                  <select name="strategy" defaultValue={loaded.input.strategyOverride ?? 'auto'} className={`${input} mt-1`}>
                    <option value="auto">Auto ({LABEL[myProfile.strategyAuto]})</option>
                    <option value="contender">Contender</option>
                    <option value="fringe">Middle of the pack</option>
                    <option value="rebuilder">Rebuilder</option>
                  </select>
                </label>
                <button className={btn}>Update</button>
              </form>
            </div>
            <ProfileTable profiles={result.profiles} />
            <p className="mt-2 text-xs text-zinc-500">
              Lineups are built from your league's roster slots using market value. Outlook comes from lineup strength
              {loaded.format.is_dynasty ? '' : ' and the standings'}; needs are positions where a team is well below the league, spare depth is valuable players outside a team's best lineup.
            </p>
          </section>

          <section className="mt-8">
            <h2 className="mb-2 text-ink">Find a trade for a player</h2>
            <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
              <label className="min-w-0 flex-1">Who do you want?
                <select name="target" defaultValue={targetId ?? ''} className={`${input} mt-1 w-full`}>
                  <option value="">Choose a player...</option>
                  {targetOptions.map(({ a, owner }) => (
                    <option key={a.id} value={a.id}>{a.name} ({a.position}, {a.team ?? 'FA'}) · {owner} · {a.value}</option>
                  ))}
                </select>
              </label>
              <button className={btn}>Find offers</button>
              {targetId && <Link href={`/leagues/${id}/trades`} className={btnGhost}>Clear</Link>}
            </form>
            {found && (
              <div className="mt-3 space-y-4">
                {found.problem === 'on_my_team' && <Notice kind="info">{found.target?.name} is already on your team.</Notice>}
                {found.problem === 'not_found' && <Notice kind="info">That player is not on any roster in this league.</Notice>}
                {found.problem === 'no_partner_value' && found.suggestions.length === 0 && (
                  <Notice kind="info">
                    Nothing in your roster makes a fair offer for {found.target?.name} that {found.ownerName} would also gain from.
                    Try a different outlook, or a player closer to your team's value.
                  </Notice>
                )}
                {found.suggestions.map((s) => (
                  <SuggestionCard key={`t:${s.give.map((a) => a.id)}:${s.get.map((a) => a.id)}`} s={s} leagueId={id} />
                ))}
              </div>
            )}
          </section>

          <section className="mt-8">
            <h2 className="mb-3 text-ink">
              Suggested trades ({result.suggestions.length})
            </h2>
            {result.suggestions.length === 0 ? (
              <div className="border-[3px] border-dashed border-ink bg-white p-8 text-center text-sm text-zinc-500">
                No trade passes every check right now. A trade needs to be roughly even on market value, move you toward
                production the market underprices, and also help the other team by their own outlook.
                Try changing your outlook above, or check back after the next data update.
              </div>
            ) : (
              <div className="space-y-4">
                {result.suggestions.map((s) => (
                  <SuggestionCard key={`${s.partnerRosterId}:${s.give.map((a) => a.id)}:${s.get.map((a) => a.id)}`} s={s} leagueId={id} />
                ))}
              </div>
            )}
            <p className="mt-3 text-xs text-zinc-500">
              Ideas, not guarantees: the other manager decides. Pick values use each team's projected draft slot (weakest lineup picks first), roster limits come from your league's slots, and personal preferences are not considered.
            </p>
          </section>
        </>
      )}

      {saved && saved.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-ink">Saved ideas</h2>
          <ul className="space-y-2">
            {saved.map((t) => {
              const status = (t.status ?? 'idea') as SavedStatus;
              const v = checkSaved(
                { give_ids: t.give_ids as string[], get_ids: t.get_ids as string[], value_delta_pct: t.value_delta_pct == null ? null : Number(t.value_delta_pct), status, snapshot: (t.snapshot as any) ?? null },
                myAssets,
                teamById.get(t.partner_roster_id) ?? null,
                nm,
              );
              return (
                <li key={t.id} className="border-[3px] border-ink bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="font-medium">
                        {(t.give_ids as string[]).map(nm).join(' + ')} <span className="text-zinc-400">for</span> {(t.get_ids as string[]).map(nm).join(' + ')}
                      </div>
                      <div className="text-xs text-zinc-500">
                        with {teamName.get(t.partner_roster_id) ?? `team ${t.partner_roster_id}`} · saved {new Date(t.created_at).toLocaleDateString('en-US', { timeZone: 'UTC' })}
                        {t.value_delta_pct != null ? ` · market ${Number(t.value_delta_pct) > 0 ? '+' : ''}${Number(t.value_delta_pct).toFixed(1)}%` : ''}
                        {v.nowDeltaPct != null && v.state !== 'invalid' ? ` (now ${v.nowDeltaPct > 0 ? '+' : ''}${v.nowDeltaPct.toFixed(1)}%)` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`pixel-badge ${status === 'accepted' ? 'bg-emerald-600 text-white' : status === 'declined' ? 'bg-red-600 text-white' : status === 'proposed' ? 'bg-sky-100 text-sky-900' : 'bg-zinc-100 text-zinc-800'}`}>
                        {STATUS_LABEL[status]}
                      </span>
                      {v.state === 'invalid' && <span className="pixel-badge bg-red-600 text-white">No longer possible</span>}
                      {v.state === 'changed' && <span className="pixel-badge bg-amber-100 text-amber-900">Market moved</span>}
                    </div>
                  </div>
                  {v.reasons.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5">{v.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
                  {v.state !== 'invalid' && (() => {
                    const theirs = teamById.get(t.partner_roster_id);
                    const give = (t.give_ids as string[]).map((x) => myAssets.get(x)).filter((a): a is Asset => !!a);
                    const get = (t.get_ids as string[]).map((x) => theirs?.get(x)).filter((a): a is Asset => !!a);
                    if (give.length === 0 || get.length === 0) return null;
                    return (
                      <ShareCard
                        data={toCardData({
                          partnerName: teamName.get(t.partner_roster_id) ?? 'another team',
                          give,
                          get,
                          deltaPct: v.nowDeltaPct ?? Number(t.value_delta_pct ?? 0),
                          kind: 'saved',
                        })}
                      />
                    );
                  })()}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {STATUSES.filter((x) => x !== status).map((x) => (
                      <form key={x} action={setTradeStatus}>
                        <input type="hidden" name="league_id" value={id} />
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="status" value={x} />
                        <button className={btnGhost}>{x === 'idea' ? 'Back to idea' : `Mark ${STATUS_LABEL[x].toLowerCase()}`}</button>
                      </form>
                    ))}
                    <form action={deleteSavedTrade}>
                      <input type="hidden" name="league_id" value={id} />
                      <input type="hidden" name="id" value={t.id} />
                      <button className={btnGhost}>Remove</button>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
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
