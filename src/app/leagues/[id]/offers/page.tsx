import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { SuggestionCard } from '@/components/SuggestionCard';
import { AppShell, Loading, Notice, btn, btnGhost, input } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { evaluateOffer, VERDICT_TEXT } from '@/lib/trades/evaluate';
import { loadTradeInput } from '@/lib/trades/load';
import type { Asset } from '@/lib/trades/types';

type Params = Promise<{ id: string }>;
type SP = Promise<Record<string, string | string[] | undefined>>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = /^[0-9A-Za-z_-]{1,30}$/;
const many = (v: string | string[] | undefined): string[] => (v == null ? [] : Array.isArray(v) ? v : [v]).filter((x) => ID.test(x)).slice(0, 6);
const VERDICT_CLS = { great: 'bg-emerald-600 text-white', good: 'bg-emerald-100 text-emerald-900', fair: 'bg-zinc-100 text-zinc-800', poor: 'bg-red-600 text-white' } as const;

function Picker({ name, assets, chosen }: { name: string; assets: Asset[]; chosen: Set<string> }) {
  return (
    <ul className="max-h-80 space-y-1 overflow-y-auto border-[3px] border-ink bg-white p-2 text-base">
      {assets.map((a) => (
        <li key={a.id}>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" name={name} value={a.id} defaultChecked={chosen.has(a.id)} />
            <span>{a.name} <span className="text-sm text-zinc-500">{a.position === 'PICK' ? 'pick' : a.position} · {a.value}</span></span>
          </label>
        </li>
      ))}
    </ul>
  );
}

async function Content({ params, searchParams }: { params: Params; searchParams: SP }) {
  const [{ id }, sp, { supabase, user }] = await Promise.all([params, searchParams, requireUser()]);
  if (!UUID.test(id)) notFound();
  const loaded = await loadTradeInput(supabase, id);
  if (!loaded) notFound();
  const me = loaded.input.teams.find((t) => t.isMine);
  const others = loaded.input.teams.filter((t) => !t.isMine);
  const partnerId = Number(typeof sp.partner === 'string' ? sp.partner : '');
  const partner = others.find((t) => t.rosterId === partnerId) ?? null;
  const giveIds = many(sp.give);
  const getIds = many(sp.get);
  const ready = loaded.hasValues && !!me;
  const result = ready && partner && giveIds.length > 0 && getIds.length > 0 ? evaluateOffer(loaded.input, partner.rosterId, giveIds, getIds) : null;
  const byValue = (a: Asset, b: Asset) => b.value - a.value;

  return (
    <AppShell email={user.email ?? ''}>
      <div className="mb-1 text-sm"><Link href={`/leagues/${id}`} className="text-zinc-500 underline">Back to {loaded.leagueName}</Link></div>
      <h1>Offer check</h1>
      <p className="mt-1 text-sm text-zinc-500">{loaded.formatLabel} · Got an offer, or drafting one? Enter both sides to see how it grades and what to counter with.</p>
      <div className="mt-4 space-y-2">
        {!loaded.hasValues && <Notice kind="info">Market values for this format are still loading.</Notice>}
        {loaded.hasValues && !me && <Notice kind="info">Your team was not found in this league. Refresh the league from its page.</Notice>}
      </div>

      {ready && (
        <form method="get" className="mt-4 flex flex-wrap items-end gap-2 text-sm">
          <label>Trade partner
            <select name="partner" defaultValue={partner?.rosterId ?? ''} className={`${input} mt-1`}>
              <option value="">Choose a team</option>
              {others.map((t) => <option key={t.rosterId} value={t.rosterId}>{t.name}</option>)}
            </select>
          </label>
          <button className={btn}>{partner ? 'Switch team' : 'Next'}</button>
        </form>
      )}

      {ready && partner && me && (
        <form method="get" className="mt-4">
          <input type="hidden" name="partner" value={partner.rosterId} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div><h2 className="mb-1 text-sm text-red-600">You give</h2><Picker name="give" assets={me.assets.filter((a) => a.value > 0).sort(byValue)} chosen={new Set(giveIds)} /></div>
            <div><h2 className="mb-1 text-sm text-emerald-600">You get from {partner.name}</h2><Picker name="get" assets={partner.assets.filter((a) => a.value > 0).sort(byValue)} chosen={new Set(getIds)} /></div>
          </div>
          <div className="mt-3 flex gap-2"><button className={btn}>Grade this offer</button><Link href={`/leagues/${id}/offers`} className={btnGhost}>Start over</Link></div>
        </form>
      )}

      {partner && (giveIds.length > 0 || getIds.length > 0) && !result && <div className="mt-4"><Notice kind="info">Choose at least one player on each side.</Notice></div>}
      {result?.problem === 'roster_limit' && <div className="mt-4"><Notice kind="info">That deal would push a roster past its limit with nobody that can be released. Add or remove a piece.</Notice></div>}
      {result?.problem === 'bad_input' && <div className="mt-4"><Notice kind="error">Those players could not be found on these rosters. Start over.</Notice></div>}

      {result?.suggestion && result.verdict && (
        <section className="mt-6 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`pixel-badge ${VERDICT_CLS[result.verdict]}`}>{VERDICT_TEXT[result.verdict]}</span>
            <span className="text-base">{result.theyMayAccept ? 'They could plausibly say yes.' : 'They are unlikely to accept as written.'}</span>
          </div>
          <SuggestionCard s={result.suggestion} leagueId={id} />
          {result.counters.length > 0 && (
            <>
              <h2 className="text-ink">Counter-offers</h2>
              {result.counters.map((c) => <SuggestionCard key={`${c.give.map((a) => a.id)}>${c.get.map((a) => a.id)}`} s={c} leagueId={id} />)}
            </>
          )}
          {result.verdict !== 'great' && result.counters.length === 0 && <Notice kind="info">No small change that helps you and still works for them. Consider asking for a pick or a bench piece on top.</Notice>}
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
