import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AppShell, Loading, Notice } from '@/components/ui';
import { requireUser } from '@/lib/auth/session';
import { simulateOutlook } from '@/lib/outlook';
import { loadSchedule } from '@/lib/scheduleLoad';
import { loadTradeInput } from '@/lib/trades/load';
import { buildProfiles } from '@/lib/trades/profile';

type Params = Promise<{ id: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Content({ params }: { params: Params }) {
  const [{ id }, { supabase, user }] = await Promise.all([params, requireUser()]);
  if (!UUID.test(id)) notFound();
  const loaded = await loadTradeInput(supabase, id);
  if (!loaded) notFound();
  const { data: lg } = await supabase.from('leagues').select('sleeper_league_id').eq('id', id).maybeSingle();
  const back = <div className="mb-1 text-sm"><Link href={`/leagues/${id}`} className="text-zinc-500 underline">Back to {loaded.leagueName}</Link></div>;

  let sched: Awaited<ReturnType<typeof loadSchedule>> | null = null;
  let failed = false;
  if (lg?.sleeper_league_id) {
    try {
      sched = await loadSchedule(lg.sleeper_league_id);
    } catch {
      failed = true;
    }
  }
  const { profiles } = buildProfiles(loaded.input);
  const teams = loaded.input.teams.map((t) => {
    const s = sched?.standings.get(t.rosterId);
    return { rosterId: t.rosterId, wins: s?.wins ?? t.wins ?? 0, losses: s?.losses ?? t.losses ?? 0, ties: s?.ties ?? t.ties ?? 0, strength: Math.max(profiles.find((p) => p.rosterId === t.rosterId)?.lineupValue ?? 0, 1) };
  });
  const out = sched && sched.inSeason && sched.schedule.length > 0 ? simulateOutlook(teams, sched.schedule, sched.playoffTeams) : null;
  const name = new Map(loaded.input.teams.map((t) => [t.rosterId, t.name]));
  const mine = loaded.input.teams.find((t) => t.isMine)?.rosterId ?? null;
  const rows = out ? teams.map((t) => ({ t, o: out.find((x) => x.rosterId === t.rosterId)! })).sort((a, b) => b.o.playoffPct - a.o.playoffPct || b.o.expectedWins - a.o.expectedWins) : [];
  const me = rows.find((r) => r.t.rosterId === mine);

  return (
    <AppShell email={user.email ?? ''}>
      {back}
      <h1>Playoff outlook</h1>
      <p className="mt-1 text-sm text-zinc-500">Plays out the rest of the regular season 2,000 times, using each team's lineup strength and Sleeper's schedule. Odds shift as results come in and rosters change.</p>
      <div className="mt-4 space-y-2">
        {failed && <Notice kind="error">Could not reach Sleeper for the schedule. Try again in a minute.</Notice>}
        {sched && !sched.inSeason && <Notice kind="info">The regular season is not in progress, so there is no schedule to project. This page comes alive during the season.</Notice>}
        {sched?.inSeason && !out && <Notice kind="info">Sleeper has no remaining regular-season games listed.</Notice>}
      </div>

      {out && sched && me && (
        <section className="mt-4 border-[3px] border-ink bg-white p-3 text-base">
          <h2 className="text-sm">Your outlook</h2>
          <p className="mt-1">
            {me.o.playoffPct}% to make the playoffs ({sched.playoffTeams} spots) · about {me.o.expectedWins} wins at the end · {me.o.gamesLeft} games left · schedule difficulty {me.o.scheduleRank} of {teams.length} (1 = hardest)
          </p>
        </section>
      )}

      {out && sched && (
        <div className="mt-4 overflow-x-auto border-[3px] border-ink bg-white">
          <table className="w-full text-left text-base">
            <thead><tr className="text-xs uppercase"><th className="p-2">Team</th><th className="p-2">Record</th><th className="p-2">Playoffs</th><th className="p-2">Proj. wins</th><th className="p-2">Schedule</th></tr></thead>
            <tbody>
              {rows.map(({ t, o }, i) => (
                <tr key={t.rosterId} className={`border-t border-zinc-300 ${t.rosterId === mine ? 'bg-[#fff1e8]' : ''} ${i === sched.playoffTeams - 1 ? 'border-b-[3px] border-b-ink' : ''}`}>
                  <td className="p-2">{name.get(t.rosterId)}{t.rosterId === mine ? ' (you)' : ''}</td>
                  <td className="p-2 tabular-nums">{t.wins}-{t.losses}{t.ties ? `-${t.ties}` : ''}</td>
                  <td className="p-2 tabular-nums">{o.playoffPct}%</td>
                  <td className="p-2 tabular-nums">{o.expectedWins}</td>
                  <td className="p-2 tabular-nums">{o.scheduleRank} of {teams.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
