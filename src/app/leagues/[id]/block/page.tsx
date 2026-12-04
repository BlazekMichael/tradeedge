import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { SuggestionCard } from '@/components/SuggestionCard';
import { AppShell, Loading, Notice, TagBadge, btn, btnGhost } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { toggleBlock } from '@/lib/trades/actions';
import { loadTradeInput } from '@/lib/trades/load';
import { shopAsset } from '@/lib/trades/shop';

type Params = Promise<{ id: string }>;
type SP = Promise<{ error?: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Content({ params, searchParams }: { params: Params; searchParams: SP }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!UUID.test(id)) notFound();
  const { supabase, user } = await requireUser();
  const loaded = await loadTradeInput(supabase, id);
  if (!loaded) notFound();
  const me = loaded.input.teams.find((t) => t.isMine);
  const ready = loaded.hasValues && !!me && loaded.input.teams.length >= 2;

  const { data: rows } = await supabase.from('trade_block').select('asset_id,created_at').eq('league_id', id).order('created_at', { ascending: true });
  const onBlock = new Set((rows ?? []).map((r) => r.asset_id as string));
  const mine = (me?.assets ?? []).filter((a) => a.value > 0).sort((a, b) => b.value - a.value);
  const blocked = mine.filter((a) => onBlock.has(a.id));
  const results = ready ? blocked.map((a) => shopAsset(loaded.input, a.id)) : [];

  const toggle = (assetId: string, on: boolean, label: string) => (
    <form action={toggleBlock}>
      <input type="hidden" name="league_id" value={id} />
      <input type="hidden" name="asset_id" value={assetId} />
      <input type="hidden" name="on" value={on ? '1' : '0'} />
      <button className={on ? btn : btnGhost}>{label}</button>
    </form>
  );

  return (
    <AppShell email={user.email ?? ''}>
      <div className="mb-1 text-sm"><Link href={`/leagues/${id}`} className="text-zinc-500 underline">Back to {loaded.leagueName}</Link></div>
      <h1>Trade block</h1>
      <p className="mt-1 text-sm text-zinc-500">{loaded.formatLabel} · Pick the players you would move and see what each team could send back.</p>

      <div className="mt-4 space-y-2">
        {sp.error && <Notice kind="error">{sp.error}</Notice>}
        {!loaded.hasValues && <Notice kind="info">Market values for this format are still loading.</Notice>}
        {loaded.hasValues && !me && <Notice kind="info">Your team was not found in this league. Refresh the league from its page.</Notice>}
      </div>

      {me && (
        <section className="mt-6">
          <h2 className="mb-2 text-ink">Your roster</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {mine.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 border-[3px] border-ink bg-white p-2 text-base">
                <span>
                  {a.position === 'PICK' ? a.name : <Link href={`/players/${a.id}`} className="underline">{a.name}</Link>}{' '}
                  <span className="text-sm text-zinc-500">{a.position === 'PICK' ? 'pick' : a.position} · {a.value}</span>
                </span>
                <span className="flex items-center gap-2"><TagBadge tag={a.tag} />{toggle(a.id, !onBlock.has(a.id), onBlock.has(a.id) ? 'Remove' : 'Shop')}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {blocked.length > 0 && (
        <section className="mt-8 space-y-6">
          <h2 className="text-ink">On the block ({blocked.length})</h2>
          {blocked.map((a, i) => {
            const r = results[i];
            return (
              <div key={a.id}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3>{a.name} <span className="text-sm text-zinc-500">value {a.value}</span></h3>
                  {toggle(a.id, false, 'Remove')}
                </div>
                {!r || r.offers.length === 0 ? (
                  <Notice kind="info">No fair offers right now. Teams either lose too much or the value does not match. Check again after values move.</Notice>
                ) : (
                  <div className="space-y-4">{r.offers.map((s) => <SuggestionCard key={`${s.partnerRosterId}:${s.get.map((x) => x.id)}`} s={s} leagueId={id} />)}</div>
                )}
              </div>
            );
          })}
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
