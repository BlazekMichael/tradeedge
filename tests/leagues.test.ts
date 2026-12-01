import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildLeagueRecords, buildPicks } from '../src/lib/leagues/build';
import { safeNext } from '../src/lib/auth/session';
import type { SleeperLeague, SleeperRoster } from '../src/lib/sources/sleeper';

const league = (over: Partial<SleeperLeague> = {}): SleeperLeague => ({
  league_id: '999', name: 'Test League', season: '2026', status: 'in_season', total_rosters: 3,
  settings: { type: 2, num_teams: 12, draft_rounds: 2 },
  scoring_settings: { rec: 1, bonus_rec_te: 0.5 },
  roster_positions: ['QB', 'RB', 'WR', 'TE', 'SUPER_FLEX', 'BN'],
  ...over,
});
const roster = (id: number, owner: string | null, players: string[] = []): SleeperRoster => ({
  roster_id: id, owner_id: owner, players, starters: players.slice(0, 1), reserve: null, taxi: null,
  settings: { wins: 5, losses: 4, fpts: 1000, fpts_decimal: 50 },
});
const rosters = [roster(1, 'u1', ['100', '200', '0']), roster(2, 'u2'), roster(3, null)];
const users = [
  { user_id: 'u1', display_name: 'Me', metadata: { team_name: 'My Team' } },
  { user_id: 'u2', display_name: 'Other' },
];

describe('buildLeagueRecords', () => {
  it('detects format, finds my roster by Sleeper user, maps names and scores', () => {
    const b = buildLeagueRecords({ league: league(), rosters, users, tradedPicks: [], sleeperUserId: 'u1' });
    expect(b.league.my_roster_id).toBe(1);
    expect(b.league.detected_format).toEqual({ is_dynasty: true, num_qbs: 2, num_teams: 12, ppr: 1, tep: 'te+' });
    const mine = b.rosters.find((r) => r.is_mine)!;
    expect(mine.team_name).toBe('My Team');
    expect(mine.player_ids).toEqual(['100', '200']); // placeholder "0" dropped
    expect(mine.fpts).toBeCloseTo(1000.5);
    expect(b.rosters.filter((r) => r.is_mine)).toHaveLength(1);
    expect(b.rosters[2].owner_name).toBeNull();
  });
  it('rejects a user who has no team in the league', () => {
    expect(() => buildLeagueRecords({ league: league(), rosters, users, tradedPicks: [], sleeperUserId: 'nope' })).toThrow(/does not own/);
  });
  it('refresh keeps the stored roster id', () => {
    const b = buildLeagueRecords({ league: league(), rosters, users, tradedPicks: [], myRosterId: 2 });
    expect(b.rosters.find((r) => r.is_mine)!.sleeper_roster_id).toBe(2);
  });
});

describe('buildPicks', () => {
  it('creates 3 seasons x rounds x teams and applies trades', () => {
    const picks = buildPicks(league(), rosters, [{ season: '2027', round: 1, roster_id: 2, owner_id: 1 }]);
    expect(picks).toHaveLength(3 * 2 * 3);
    expect(Math.min(...picks.map((p) => p.season))).toBe(2027); // in season: 2026 draft is done
    const traded = picks.find((p) => p.season === 2027 && p.round === 1 && p.original_roster_id === 2)!;
    expect(traded.current_roster_id).toBe(1);
    const own = picks.find((p) => p.season === 2027 && p.round === 1 && p.original_roster_id === 1)!;
    expect(own.current_roster_id).toBe(1);
  });
  it('pre-draft leagues include this season; redraft has none', () => {
    expect(Math.min(...buildPicks(league({ status: 'pre_draft' }), rosters, []).map((p) => p.season))).toBe(2026);
    expect(buildPicks(league({ settings: { type: 0, num_teams: 12 } }), rosters, [])).toEqual([]);
  });
});

describe('safeNext', () => {
  it('only allows same-site paths', () => {
    expect(safeNext('/leagues/1')).toBe('/leagues/1');
    expect(safeNext('https://evil.com')).toBe('/dashboard');
    expect(safeNext('//evil.com')).toBe('/dashboard');
    expect(safeNext('/\\evil.com')).toBe('/dashboard');
    expect(safeNext(null)).toBe('/dashboard');
  });
});

describe('database as a signed-in user', () => {
  let db: PGlite;
  const U1 = '11111111-1111-1111-1111-111111111111';
  const U2 = '22222222-2222-2222-2222-222222222222';
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create schema auth;
      create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create role anon; create role authenticated; create role service_role bypassrls;
      grant usage on schema auth to anon, authenticated, service_role;
      grant execute on function auth.uid() to anon, authenticated, service_role;`);
    const dir = join(process.cwd(), 'supabase/migrations');
    for (const f of readdirSync(dir).sort()) {
      await db.exec(readFileSync(join(dir, f), 'utf8').replace(/create extension if not exists pgcrypto;/i, ''));
    }
    await db.exec(`insert into auth.users (id, email) values ('${U1}','a@x.com'), ('${U2}','b@x.com')`);
  });
  afterAll(async () => db.close());
  const as = async (uid: string, fn: () => Promise<void>) => {
    await db.exec(`select set_config('request.jwt.claim.sub','${uid}',false); set role authenticated;`);
    try { await fn(); } finally { await db.exec('reset role;'); }
  };

  it('saves, re-syncs without losing the override, and isolates users', async () => {
    const b = buildLeagueRecords({ league: league(), rosters, users, tradedPicks: [], sleeperUserId: 'u1' });
    let leagueId = '';
    await as(U1, async () => {
      const ins = await db.query<{ id: string }>(
        `insert into leagues (user_id, sleeper_league_id, season, name, my_roster_id, roster_positions, scoring_settings, detected_format)
         values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
        [U1, b.league.sleeper_league_id, b.league.season, b.league.name, b.league.my_roster_id, b.league.roster_positions,
         JSON.stringify(b.league.scoring_settings), JSON.stringify(b.league.detected_format)]);
      leagueId = ins.rows[0].id;
      await db.query(`update leagues set format_override = $1 where id = $2`, [JSON.stringify({ tep: 'te++' }), leagueId]);
      for (const r of b.rosters) {
        await db.query(
          `insert into league_rosters (league_id, sleeper_roster_id, owner_sleeper_id, owner_name, team_name, wins, losses, ties, fpts,
             player_ids, starter_ids, reserve_ids, taxi_ids, is_mine) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [leagueId, r.sleeper_roster_id, r.owner_sleeper_id, r.owner_name, r.team_name, r.wins, r.losses, r.ties, r.fpts,
           r.player_ids, r.starter_ids, r.reserve_ids, r.taxi_ids, r.is_mine]);
      }
      for (const p of b.picks) {
        await db.query(`insert into league_picks (league_id, season, round, original_roster_id, current_roster_id) values ($1,$2,$3,$4,$5)`,
          [leagueId, p.season, p.round, p.original_roster_id, p.current_roster_id]);
      }
      // the upsert the app issues on refresh: override column is not in the payload
      await db.query(
        `insert into leagues (user_id, sleeper_league_id, season, name, my_roster_id, detected_format)
         values ($1,$2,$3,$4,$5,$6) on conflict (user_id, sleeper_league_id) do update set name = excluded.name, detected_format = excluded.detected_format`,
        [U1, b.league.sleeper_league_id, b.league.season, 'Renamed', 1, JSON.stringify(b.league.detected_format)]);
      const r = await db.query<{ name: string; format_override: any }>(`select name, format_override from leagues where id = $1`, [leagueId]);
      expect(r.rows[0].name).toBe('Renamed');
      expect(r.rows[0].format_override).toEqual({ tep: 'te++' });
    });
    await as(U2, async () => {
      expect((await db.query(`select 1 from leagues`)).rows).toHaveLength(0);
      expect((await db.query(`select 1 from league_rosters`)).rows).toHaveLength(0);
      await expect(db.query(`delete from leagues where id = $1`, [leagueId])).resolves.toBeDefined();
    });
    await as(U1, async () => {
      expect((await db.query(`select 1 from leagues where id = $1`, [leagueId])).rows).toHaveLength(1); // U2 deleted nothing
    });
  });

  it('signed-in users can read shared data the dashboard needs', async () => {
    await as(U1, async () => {
      for (const t of ['players', 'player_scores', 'scoring_formats', 'fc_values_latest']) {
        await expect(db.query(`select 1 from ${t} limit 1`)).resolves.toBeDefined();
      }
      await expect(db.query(`insert into player_scores (format_id, season, sleeper_id, position, weights_version) values (1,2026,'x','WR',1)`)).rejects.toThrow();
    });
  });
});
