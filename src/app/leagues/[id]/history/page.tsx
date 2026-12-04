import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AppShell, Loading, Notice } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { historyEntry, type Aging } from '@/lib/trades/history';
import { loadTradeInput } from '@/lib/trades/load';
import { judgeTrade, parseTrades, sideValue, type LeagueTrade } from '@/lib/trades/transactions';
import { loadLeagueTransactions, loadPlayerInfo, loadValuesAt } from '@/lib/trades/transactionsLoad';
import type { Asset } from '@/lib/trades/types';

type Params = Promise<{ id: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AGING: Record<Aging, { text: string; cls: string }> = {
  better: { text: 'Aging well', cls: 'bg-emerald-600 text-white' },
  worse: { text: 'Aging poorly', cls: 'bg-red-600 text-white' },
  steady: { text: 'Holding steady', cls: 'bg-zinc-100 text-zinc-800' },
  unknown: { text: 'Not enough data', cls: 'bg-zinc-100 text-zinc-800' },
};
const pct = (n: number | null) => (n == null ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);

async function Content({ params }: { params: Params }) {
  const [{ id }, { supabase, user }] = await Promise.all([params, requireUser()]);
  if (!UUID.test(id)) notFound();
  const loaded = await loadTradeInput(supabase, id);
  if (!loaded) notFound();
  // Trades that actually happened in the league, straight from Sleeper.
  const { data: lgRow } = await supabase.from('leagues').select('sleeper_league_id').eq('id', id).maybeSingle();
  let trades: LeagueTrade[] = [];
  let fetchFailed = false;
  if (lgRow?.sleeper_league_id) {
    try {
      trades = parseTrades(await loadLeagueTransactions(lgRow.sleeper_league_id)).slice(0, 40);
    } catch {
      fetchFailed = true;
    }
  }
  const tradeIds = [...new Set(trades.flatMap((t) => t.sides.flatMap((s) => s.players)))];
  const info = trades.length ? await loadPlayerInfo(supabase, loaded.formatId, tradeIds) : new Map();
  const playerNow = new Map<string, number>([...info].filter(([, v]) => v.value != null).map(([k, v]) => [k, v.value as number]));
  const pickNow = new Map<string, number>();
  for (const t of loaded.input.teams) for (const a of t.assets) if (a.position === 'PICK') pickNow.set(a.id, a.value);
  const thenMaps = loaded.formatId == null ? [] : await Promise.all(trades.slice(0, 15).map((t) => loadValuesAt(supabase, loaded.formatId!, t.sides.flatMap((s) => s.players), new Date(t.at))));
  const teamNames = new Map(loaded.input.teams.map((t) => [t.rosterId, t.name]));
  const myRoster = loaded.input.teams.find((t) => t.isMine)?.rosterId ?? null;
  const pickLabel = (p: { season: number; round: number; originalRosterId: number }) => `${p.season} round ${p.round} pick (${teamNames.get(p.originalRosterId) ?? `team ${p.originalRosterId}`})`;
  const when = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  const { data: rows } = await supabase
    .from('saved_trades')
    .select('id,partner_roster_id,give_ids,get_ids,status_updated_at,created_at,snapshot')
    .eq('league_id', id)
    .eq('status', 'accepted')
    .order('status_updated_at', { ascending: false });
  const any = new Map<string, Asset>();
  for (const t of loaded.input.teams) for (const a of t.assets) any.set(a.id, a);
  const teamName = new Map(loaded.input.teams.map((t) => [t.rosterId, t.name]));
  const nm = (x: string) => loaded.nameById.get(x) ?? `Player ${x}`;
  const entries = (rows ?? []).map((r) => ({ r, h: historyEntry({ give_ids: r.give_ids as string[], get_ids: r.get_ids as string[], snapshot: (r.snapshot as any) ?? null }, any) }));
  const better = entries.filter((e) => e.h.aging === 'better').length;
  const worse = entries.filter((e) => e.h.aging === 'worse').length;

  return (
    <AppShell email={user.email ?? ''}>
      <div className="mb-1 text-sm"><Link href={`/leagues/${id}`} className="text-zinc-500 underline">Back to {loaded.leagueName}</Link></div>
      <h1>Trade history</h1>
      <p className="mt-1 text-sm text-zinc-500">Completed trades in this league (pulled from Sleeper, most recent first) judged by today's market values. Draft picks already used and players without a value are left out of the totals and noted.</p>
      <section className="mt-6">
        <h2 className="mb-2 text-ink">Trades in your league</h2>
        {fetchFailed && <Notice kind="error">Could not reach Sleeper for the trade log. Try again in a minute.</Notice>}
        {!fetchFailed && trades.length === 0 && <Notice kind="info">No completed trades found in this league's recent seasons.</Notice>}
        <ul className="space-y-3">
          {trades.map((t, i) => {
            const then = i < thenMaps.length ? thenMaps[i] : null;
            const sides = t.sides.map((s) => ({ s, now: sideValue(s, playerNow, pickNow), then: then && s.players.every((p) => then.has(p)) && s.picks.length === 0 ? Math.round(s.players.reduce((n, p) => n + (then.get(p) ?? 0), 0)) : null }));
            const v = judgeTrade(sides.map((x) => ({ rosterId: x.s.rosterId, value: x.now.value })));
            const mine = myRoster != null && t.sides.some((s) => s.rosterId === myRoster);
            return (
              <li key={t.id} className={`border-[3px] border-ink p-3 text-base ${mine ? 'bg-[#fff1e8]' : 'bg-white'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-zinc-500">{when(t.at)}{mine ? ' · your trade' : ''}</span>
                  <span className={`pixel-badge ${v.winner == null ? 'bg-zinc-100 text-zinc-800' : v.winner === myRoster ? 'bg-emerald-600 text-white' : mine ? 'bg-red-600 text-white' : 'bg-sky-100 text-sky-900'}`}>
                    {v.winner == null ? 'About even today' : `${teamNames.get(v.winner) ?? `Team ${v.winner}`} ahead ${v.marginPct}%`}
                  </span>
                </div>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  {sides.map(({ s, now, then: th }) => (
                    <div key={s.rosterId}>
                      <h3 className="text-sm">{teamNames.get(s.rosterId) ?? `Team ${s.rosterId}`} received</h3>
                      <ul className="text-base">
                        {s.players.map((p) => <li key={p}>{info.get(p)?.name ?? `Player ${p}`} <span className="text-sm text-zinc-500">{info.get(p)?.position ?? ''}</span></li>)}
                        {s.picks.map((p) => <li key={`${p.season}${p.round}${p.originalRosterId}`}>{pickLabel(p)}</li>)}
                      </ul>
                      <p className="text-sm text-zinc-500">Value today {now.value || '—'}{th != null ? ` · then ${th}` : ''}{now.unknown > 0 ? ` · ${now.unknown} piece${now.unknown === 1 ? '' : 's'} without a value` : ''}</p>
                    </div>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <h2 className="mb-2 mt-8 text-ink">Ideas you accepted</h2>
      {entries.length === 0 ? (
        <div className="mt-4"><Notice kind="info">No accepted trades yet. When a saved idea goes through, mark it Accepted on the trades page and it shows up here.</Notice></div>
      ) : (
        <>
          <p className="mt-3 text-base">{entries.length} trade{entries.length === 1 ? '' : 's'} · {better} aging well · {worse} aging poorly</p>
          <ul className="mt-3 space-y-3">
            {entries.map(({ r, h }) => (
              <li key={r.id} className="border-[3px] border-ink bg-white p-3 text-base">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-medium">{(r.give_ids as string[]).map(nm).join(' + ')} <span className="text-zinc-400">for</span> {(r.get_ids as string[]).map(nm).join(' + ')}</div>
                    <div className="text-sm text-zinc-500">with {teamName.get(r.partner_roster_id) ?? `team ${r.partner_roster_id}`} · {new Date(r.status_updated_at ?? r.created_at).toLocaleDateString('en-US', { timeZone: 'UTC' })}</div>
                  </div>
                  <span className={`pixel-badge ${AGING[h.aging].cls}`}>{AGING[h.aging].text}</span>
                </div>
                <p className="mt-2 text-sm">
                  Then: gave {h.thenGive || '—'}, got {h.thenGet || '—'} ({pct(h.thenDeltaPct)}) · Now: gave {h.nowGive ?? '—'}, got {h.nowGet ?? '—'} ({pct(h.nowDeltaPct)})
                </p>
              </li>
            ))}
          </ul>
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
