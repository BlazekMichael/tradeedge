import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AppShell, Loading, Notice, btnGhost } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { suggestTrades } from '@/lib/trades/engine';
import { loadTradeInput } from '@/lib/trades/load';
import { rankMates } from '@/lib/trades/mates';
import { offerLine } from '@/lib/trades/offer';
import { isPlayer } from '@/lib/trades/types';

type Params = Promise<{ id: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LABEL = { contender: 'Contender', fringe: 'Middle', rebuilder: 'Rebuilder' } as const;

async function Content({ params }: { params: Params }) {
  const [{ id }, { supabase, user }] = await Promise.all([params, requireUser()]);
  if (!UUID.test(id)) notFound();
  const loaded = await loadTradeInput(supabase, id);
  if (!loaded) notFound();
  const ready = loaded.hasValues && loaded.input.teams.some((t) => t.isMine) && loaded.input.teams.length >= 2;
  const result = ready ? suggestTrades(loaded.input) : null;
  const mates = result ? rankMates(result.profiles) : [];
  const bestFor = new Map<number, (typeof result extends null ? never : NonNullable<typeof result>['suggestions'][number])>();
  for (const s of result?.suggestions ?? []) if (!bestFor.has(s.partnerRosterId)) bestFor.set(s.partnerRosterId, s);
  const teamById = new Map(loaded.input.teams.map((t) => [t.rosterId, t]));

  return (
    <AppShell email={user.email ?? ''}>
      <div className="mb-1 text-sm"><Link href={`/leagues/${id}`} className="text-zinc-500 underline">Back to {loaded.leagueName}</Link></div>
      <h1>League mates</h1>
      <p className="mt-1 text-sm text-zinc-500">{loaded.formatLabel} · Teams sorted by how well their roster fits yours. A need is a position where a team is thin; spare depth is a valuable player outside their best lineup.</p>
      {!ready && <div className="mt-4"><Notice kind="info">Trade data is not ready for this league yet.</Notice></div>}

      <ul className="mt-4 space-y-3">
        {mates.map(({ team, fit }) => {
          const t = teamById.get(team.rosterId);
          const record = t && t.wins != null ? `${t.wins}-${t.losses}${t.ties ? `-${t.ties}` : ''}` : null;
          const top = t?.assets.filter(isPlayer).sort((a, b) => b.value - a.value).slice(0, 3).map((a) => a.name).join(', ');
          const idea = bestFor.get(team.rosterId);
          return (
            <li key={team.rosterId} className="border-[3px] border-ink bg-white p-3 text-base">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base">{team.name}</h2>
                  <p className="text-sm text-zinc-500">{LABEL[team.strategy]} · lineup rank #{team.rank}{record ? ` · ${record}` : ''}{top ? ` · top: ${top}` : ''}</p>
                </div>
                <span className={`pixel-badge ${fit.score >= 3 ? 'bg-emerald-600 text-white' : fit.score >= 1 ? 'bg-emerald-100 text-emerald-900' : 'bg-zinc-100 text-zinc-800'}`}>
                  {fit.score >= 3 ? 'Great fit' : fit.score >= 1 ? 'Some fit' : 'Little overlap'}
                </span>
              </div>
              <p className="mt-2">
                Needs: {team.needs.join(', ') || 'none'} · Spare depth: {team.surplus.join(', ') || 'none'}
              </p>
              {(fit.theyCanHelp.length > 0 || fit.iCanHelp.length > 0) && (
                <p className="text-sm text-zinc-600">
                  {fit.theyCanHelp.length > 0 && <>They can help you at {fit.theyCanHelp.join(', ')}. </>}
                  {fit.iCanHelp.length > 0 && <>You can help them at {fit.iCanHelp.join(', ')}.</>}
                </p>
              )}
              {idea && <p className="mt-1 text-sm">Best idea: {offerLine(idea)}</p>}
              <div className="mt-2 flex gap-2">
                <Link href={`/leagues/${id}/offers?partner=${team.rosterId}`} className={btnGhost}>Draft an offer</Link>
              </div>
            </li>
          );
        })}
      </ul>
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
