'use server';

import { redirect } from 'next/navigation';
import { requireUser } from '../auth/session';

const field = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_LIST = /^[0-9A-Za-z,]{1,200}$/;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const back = (leagueId: string, error: string) => `/leagues/${leagueId}/trades?error=${encodeURIComponent(error)}`;

/** Auto (null) or one of the three strategies, for MY team only. */
export async function setStrategy(fd: FormData): Promise<void> {
  const { supabase } = await requireUser();
  const id = field(fd, 'league_id');
  if (!UUID.test(id)) redirect('/dashboard');
  const v = field(fd, 'strategy');
  const value = v === 'contender' || v === 'fringe' || v === 'rebuilder' ? v : null;
  const { error } = await supabase.from('leagues').update({ strategy_override: value }).eq('id', id);
  redirect(error ? back(id, error.message) : `/leagues/${id}/trades`);
}

/** Saves a suggestion exactly as shown. The numbers come from the form, so they are re-checked against the league. */
export async function saveTrade(fd: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const leagueId = field(fd, 'league_id');
  if (!UUID.test(leagueId)) redirect('/dashboard');
  let dest = `/leagues/${leagueId}/trades`;
  try {
    const give = field(fd, 'give_ids');
    const get = field(fd, 'get_ids');
    const partner = Number(field(fd, 'partner_roster_id'));
    const delta = Number(field(fd, 'delta_pct'));
    if (!ID_LIST.test(give) || !ID_LIST.test(get) || !Number.isInteger(partner) || partner < 1 || partner > 32767) {
      throw new Error('Invalid trade');
    }
    // The league must be one of this user's own (RLS hides everyone else's).
    const { data: lg } = await supabase.from('leagues').select('id').eq('id', leagueId).maybeSingle();
    if (!lg) throw new Error('League not found');

    let rationale: unknown = null;
    try {
      rationale = JSON.parse(field(fd, 'rationale') || 'null');
    } catch {
      rationale = null;
    }
    const { error } = await supabase.from('saved_trades').insert({
      user_id: user.id,
      league_id: leagueId,
      partner_roster_id: partner,
      give_ids: give.split(','),
      get_ids: get.split(','),
      value_delta_pct: Number.isFinite(delta) ? Math.max(-999, Math.min(999, delta)) : null,
      rationale,
    });
    if (error) throw new Error(error.message);
  } catch (e) {
    dest = back(leagueId, msg(e));
  }
  redirect(dest);
}

export async function deleteSavedTrade(fd: FormData): Promise<void> {
  const { supabase } = await requireUser();
  const leagueId = field(fd, 'league_id');
  const id = field(fd, 'id');
  if (!UUID.test(leagueId) || !UUID.test(id)) redirect('/dashboard');
  const { error } = await supabase.from('saved_trades').delete().eq('id', id);
  redirect(error ? back(leagueId, error.message) : `/leagues/${leagueId}/trades`);
}
