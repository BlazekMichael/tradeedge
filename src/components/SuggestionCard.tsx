import { saveTrade } from '@/lib/trades/actions';
import ShareCard from '@/components/ShareCard';
import { TagBadge, btnGhost } from '@/components/ui';
import { toCardData } from '@/components/share/data';
import type { Asset, Strategy, Suggestion } from '@/lib/trades/types';

const LABEL: Record<Strategy, string> = { contender: 'Contender', fringe: 'Middle of the pack', rebuilder: 'Rebuilder' };
const STRAT_CLS: Record<Strategy, string> = {
  contender: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100',
  fringe: 'bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200',
  rebuilder: 'bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100',
};

export function StrategyBadge({ s }: { s: Strategy }) {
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

export function SuggestionCard({ s, leagueId }: { s: Suggestion; leagueId: string }) {
  const rationale = JSON.stringify({ for_you: s.forYou, for_them: s.forThem });
  return (
    <article className="border-[3px] border-ink bg-white p-4">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3>Trade with {s.partnerName}</h3>
          <StrategyBadge s={s.partnerStrategy} />
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900 dark:text-amber-100">
            {s.kind === 'value' ? 'Buy low / sell high' : s.kind === 'target' ? 'Your target' : s.kind === 'offer' ? 'Offer check' : 'Fills a need'}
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

