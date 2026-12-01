'use server';

import { redirect } from 'next/navigation';
import { requireUser } from '../auth/session';
import { normalizeFormat } from '../format';
import type { LeagueFormat } from '../types';
import { scheduleFormatData } from './ensureData';
import { syncLeague } from './sync';

const SLEEPER_ID = /^\d{1,24}$/;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const field = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const back = (path: string, error: string) => `${path}${path.includes('?') ? '&' : '?'}error=${encodeURIComponent(error)}`;

export async function linkLeague(fd: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const sleeperLeagueId = field(fd, 'league_id');
  const sleeperUserId = field(fd, 'sleeper_user_id');
  const username = field(fd, 'username');
  if (!SLEEPER_ID.test(sleeperLeagueId) || !SLEEPER_ID.test(sleeperUserId)) redirect(back('/leagues/link', 'Invalid league'));

  let dest: string;
  try {
    const r = await syncLeague(supabase, user.id, sleeperLeagueId, { sleeperUserId });
    await scheduleFormatData(supabase, r.format);
    dest = `/leagues/${r.leagueId}`;
  } catch (e) {
    dest = back(`/leagues/link?username=${encodeURIComponent(username)}`, msg(e));
  }
  redirect(dest);
}

export async function refreshLeague(fd: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const id = field(fd, 'id');
  const here = `/leagues/${id}`;
  let dest = here;
  try {
    const { data, error } = await supabase
      .from('leagues').select('sleeper_league_id,my_roster_id').eq('id', id).maybeSingle();
    if (error || !data) throw new Error('League not found');
    const r = await syncLeague(supabase, user.id, data.sleeper_league_id, { myRosterId: data.my_roster_id });
    await scheduleFormatData(supabase, r.format);
  } catch (e) {
    dest = back(here, msg(e));
  }
  redirect(dest);
}

const pick = (fd: FormData, k: string) => {
  const v = field(fd, k);
  return v === '' || v === 'auto' ? undefined : v;
};

/** Each field is "auto" (use what Sleeper says) or an explicit value. */
export async function saveFormat(fd: FormData): Promise<void> {
  const { supabase } = await requireUser();
  const id = field(fd, 'id');
  const here = `/leagues/${id}`;
  let dest = here;
  try {
    const o: Record<string, unknown> = {};
    const dyn = pick(fd, 'is_dynasty');
    if (dyn) o.is_dynasty = dyn === 'dynasty';
    const qbs = pick(fd, 'num_qbs');
    if (qbs) o.num_qbs = Number(qbs);
    const teams = pick(fd, 'num_teams');
    if (teams) o.num_teams = Number(teams);
    const ppr = pick(fd, 'ppr');
    if (ppr) o.ppr = Number(ppr);
    const tep = pick(fd, 'tep');
    if (tep) o.tep = tep;
    const override = Object.keys(o).length ? (o as Partial<LeagueFormat>) : null;

    const { data, error } = await supabase
      .from('leagues').update({ format_override: override }).eq('id', id).select('detected_format').maybeSingle();
    if (error || !data) throw new Error(error?.message ?? 'League not found');
    const effective = normalizeFormat({ ...(data.detected_format as object), ...(override ?? {}) } as any);
    await scheduleFormatData(supabase, effective);
  } catch (e) {
    dest = back(here, msg(e));
  }
  redirect(dest);
}

export async function deleteLeague(fd: FormData): Promise<void> {
  const { supabase } = await requireUser();
  const { error } = await supabase.from('leagues').delete().eq('id', field(fd, 'id'));
  redirect(error ? back('/dashboard', error.message) : '/dashboard');
}
