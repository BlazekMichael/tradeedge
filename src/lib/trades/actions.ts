'use server';

import { redirect } from 'next/navigation';
import { requireUser } from '../auth/session';
import { loadTradeInput } from './load';
import { STATUSES, type SavedStatus } from './saved';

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

    // Check the deal against the league as it stands now, and remember today's values for later comparison.
    const loaded = await loadTradeInput(supabase, leagueId);
    const mineTeam = loaded?.input.teams.find((t) => t.isMine);
    const theirTeam = loaded?.input.teams.find((t) => t.rosterId === partner);
    if (!loaded || !mineTeam || !theirTeam) throw new Error('Could not check this trade against the league');
    const mineById = new Map(mineTeam.assets.map((a) => [a.id, a]));
    const theirById = new Map(theirTeam.assets.map((a) => [a.id, a]));
    const giveIds = give.split(',');
    const getIds = get.split(',');
    if (!giveIds.every((x) => mineById.has(x)) || !getIds.every((x) => theirById.has(x))) {
      throw new Error('This trade no longer matches the rosters. Reload the page and pick it again.');
    }
    const values: Record<string, number> = {};
    for (const x of giveIds) values[x] = mineById.get(x)!.value;
    for (const x of getIds) values[x] = theirById.get(x)!.value;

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
      snapshot: { values },
    });
    if (error) throw new Error(error.message);
    dest = `/leagues/${leagueId}/trades?celebrate=saved`;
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

/** Moves a saved idea along: idea, proposed, accepted or declined. */
export async function setTradeStatus(fd: FormData): Promise<void> {
  const { supabase } = await requireUser();
  const leagueId = field(fd, 'league_id');
  const id = field(fd, 'id');
  const status = field(fd, 'status') as SavedStatus;
  if (!UUID.test(leagueId) || !UUID.test(id)) redirect('/dashboard');
  if (!STATUSES.includes(status)) redirect(back(leagueId, 'Unknown status'));
  const { error } = await supabase
    .from('saved_trades')
    .update({ status, status_updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('league_id', leagueId);
  redirect(error ? back(leagueId, error.message) : `/leagues/${leagueId}/trades${status === 'accepted' ? '?celebrate=accepted' : ''}`);
}

const ASSET_ID = /^[0-9A-Za-z_-]{1,30}$/;

/** Puts one of MY players or picks on the trade block (or takes it off). */
export async function toggleBlock(fd: FormData): Promise<void> {
  const { supabase, user } = await requireUser();
  const leagueId = field(fd, 'league_id');
  if (!UUID.test(leagueId)) redirect('/dashboard');
  const dest = `/leagues/${leagueId}/block`;
  const assetId = field(fd, 'asset_id');
  const on = field(fd, 'on') === '1';
  if (!ASSET_ID.test(assetId)) redirect(`${dest}?error=${encodeURIComponent('Invalid player')}`);
  try {
    if (on) {
      const loaded = await loadTradeInput(supabase, leagueId);
      const mine = loaded?.input.teams.find((t) => t.isMine);
      if (!mine?.assets.some((a) => a.id === assetId)) throw new Error('That player is not on your team');
      const { error } = await supabase.from('trade_block').upsert({ league_id: leagueId, user_id: user.id, asset_id: assetId }, { onConflict: 'league_id,asset_id', ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabase.from('trade_block').delete().eq('league_id', leagueId).eq('asset_id', assetId);
      if (error) throw new Error(error.message);
    }
  } catch (e) {
    redirect(`${dest}?error=${encodeURIComponent(msg(e))}`);
  }
  redirect(dest);
}
