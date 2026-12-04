import { userClient } from '@/lib/supabase/server';
import { clip, recordText, type BoardRow } from '@/lib/board';
import BoardView from './BoardView';

/** Looks up your record in each linked league. Draws nothing if you are signed out, have no leagues, or anything fails. */
export default async function StadiumBoard() {
  let rows: BoardRow[] = [];
  try {
    const db = await userClient();
    const { data: u } = await db.auth.getUser();
    if (!u.user) return null;
    const { data } = await db.from('league_rosters').select('wins,losses,ties,leagues(name)').eq('is_mine', true).limit(12);
    rows = (data ?? [])
      .map((r: any) => ({ name: clip((Array.isArray(r.leagues) ? r.leagues[0] : r.leagues)?.name ?? 'League'), record: recordText(r.wins, r.losses, r.ties) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return null;
  }
  return rows.length ? <BoardView rows={rows} /> : null;
}
