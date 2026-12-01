import { Suspense } from 'react';
import { AppShell, Loading, Notice, btn, btnGhost, input } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { linkLeague } from '@/lib/leagues/actions';
import { getState, getUser, getUserLeagues, type SleeperLeague, type SleeperUser } from '@/lib/sources/sleeper';

// The link action also fetches FantasyCalc values and recomputes scores in the background.
export const maxDuration = 60;

type SP = Promise<{ username?: string; season?: string; error?: string }>;

async function Content({ searchParams }: { searchParams: SP }) {
  const [{ user }, sp] = await Promise.all([requireUser(), searchParams]);
  const username = (sp.username ?? '').trim();

  let sleeperUser: SleeperUser | null = null;
  let leagues: SleeperLeague[] = [];
  let season = sp.season && /^\d{4}$/.test(sp.season) ? sp.season : '';
  let problem = sp.error ?? '';

  if (username) {
    try {
      if (!season) season = String((await getState()).season);
      sleeperUser = await getUser(username);
      if (!sleeperUser) problem = `No Sleeper user named "${username}"`;
      else leagues = await getUserLeagues(sleeperUser.user_id, season);
    } catch (e) {
      problem = `Sleeper could not be reached: ${e instanceof Error ? e.message : e}`;
    }
  }

  return (
    <AppShell email={user.email ?? ''}>
      <h1 className="mb-4 text-2xl font-semibold">Link a Sleeper league</h1>
      <form className="mb-6 flex max-w-md gap-2" method="get">
        <input className={input} name="username" defaultValue={username} placeholder="Sleeper username" required />
        {season && <input type="hidden" name="season" value={season} />}
        <button className={btn}>Find</button>
      </form>
      <p className="mb-6 text-sm text-zinc-500">
        Your username is read-only public information; TradeEdge never asks for your Sleeper password.
      </p>
      {problem && <Notice kind="error">{problem}</Notice>}

      {sleeperUser && !problem && leagues.length === 0 && (
        <p className="text-sm text-zinc-500">
          No {season} NFL leagues found for {sleeperUser.display_name}.{' '}
          <a className="underline" href={`?username=${encodeURIComponent(username)}&season=${Number(season) - 1}`}>
            Try {Number(season) - 1}
          </a>
        </p>
      )}

      {leagues.length > 0 && sleeperUser && (
        <ul className="space-y-2">
          {leagues.map((l) => (
            <li key={l.league_id} className="flex items-center justify-between rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <div>
                <div className="font-medium">{l.name}</div>
                <div className="text-xs text-zinc-500">
                  {l.total_rosters} teams · {l.season} · {l.settings?.type === 2 ? 'Dynasty' : l.settings?.type === 1 ? 'Keeper' : 'Redraft'}
                </div>
              </div>
              <form action={linkLeague}>
                <input type="hidden" name="league_id" value={l.league_id} />
                <input type="hidden" name="sleeper_user_id" value={sleeperUser!.user_id} />
                <input type="hidden" name="username" value={username} />
                <button className={btnGhost}>Link</button>
              </form>
            </li>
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
