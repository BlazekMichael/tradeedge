import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Runs the real migrations in an in-process Postgres with a small Supabase stub
 * (auth schema, auth.uid(), anon/authenticated/service_role roles) so triggers,
 * the view, the id-map function and RLS are actually exercised.
 */
const STUB = `
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create role anon; create role authenticated; create role service_role bypassrls;
`;
// A bare modern Supabase project: roles can use the auth schema, but NO table grants exist
// until migration 0003 adds them (so these tests prove 0003 is sufficient).
const GRANTS = `
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
`;

let db: PGlite;
const dir = join(process.cwd(), 'supabase/migrations');
const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  for (const f of readdirSync(dir).sort()) {
    // pgcrypto is not bundled in PGlite; gen_random_uuid() is core since PG13 anyway.
    await db.exec(readFileSync(join(dir, f), 'utf8').replace(/create extension if not exists pgcrypto;/i, ''));
  }
  await db.exec(GRANTS);
});
afterAll(async () => db.close());

const asUser = async (uid: string | null, fn: () => Promise<void>) => {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role authenticated;`);
  try { await fn(); } finally { await db.exec('reset role;'); }
};

describe('migrations', () => {
  it('apply cleanly and seed 144 formats + 19 weights', async () => {
    expect((await db.query<{ n: number }>('select count(*)::int n from scoring_formats')).rows[0].n).toBe(144);
    expect((await db.query<{ n: number }>('select count(*)::int n from scoring_weights')).rows[0].n).toBe(19);
    const sums = await db.query<{ position: string; s: string }>(
      'select position, sum(weight)::text s from scoring_weights group by 1 order by 1');
    expect(sums.rows.every((r) => Number(r.s) === 1)).toBe(true);
  });

  it('creates a profile on signup', async () => {
    await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${U1}', 'a@x.com', '{"full_name":"Ann"}'), ('${U2}', 'b@x.com', '{}')`);
    const r = await db.query<{ display_name: string }>(`select display_name from profiles order by display_name`);
    expect(r.rows.map((x) => x.display_name)).toEqual(['Ann', 'b']);
  });
});

describe('FantasyCalc 3-hour trigger and latest view', () => {
  it('blocks a second snapshot within 3h, allows it after, per format', async () => {
    await db.exec(`insert into fc_snapshots (format_id, fetched_at) values (1, '2026-11-24 12:00+00')`);
    await expect(db.exec(`insert into fc_snapshots (format_id, fetched_at) values (1, '2026-11-24 14:59+00')`))
      .rejects.toThrow(/minimum interval is 3 hours/);
    await db.exec(`insert into fc_snapshots (format_id, fetched_at) values (2, '2026-11-24 12:30+00')`); // other format ok
    await db.exec(`insert into fc_snapshots (format_id, fetched_at) values (1, '2026-11-24 15:00+00')`); // exactly 3h ok
  });

  it('only exposes complete snapshots, newest per format', async () => {
    const snaps = (await db.query<{ id: number; fetched_at: string }>(
      `select id, fetched_at from fc_snapshots where format_id = 1 order by id`)).rows;
    expect(snaps).toHaveLength(2);
    const [older, newer] = snaps;
    await db.exec(`insert into fc_values (snapshot_id, sleeper_id, player_name, value) values (${older.id}, '4984', 'Josh Allen', 9000), (${newer.id}, '4984', 'Josh Allen', 9500)`);
    // newer snapshot is still incomplete: view must serve the older complete one
    await db.exec(`update fc_snapshots set complete = true where id = ${older.id}`);
    let v = await db.query<{ value: number }>(`select value from fc_values_latest where format_id = 1`);
    expect(v.rows.map((r) => r.value)).toEqual([9000]);
    await db.exec(`update fc_snapshots set complete = true where id = ${newer.id}`);
    v = await db.query(`select value from fc_values_latest where format_id = 1`);
    expect(v.rows.map((r) => r.value)).toEqual([9500]);
  });
});

describe('apply_player_idmap', () => {
  it('maps ids, and moves a gsis_id between sleeper ids without tripping UNIQUE', async () => {
    await db.exec(`insert into players (sleeper_id, full_name, position) values ('1','A','WR'),('2','B','WR'),('3','C','RB')`);
    const call = (rows: object[]) => db.query<{ n: number }>(`select apply_player_idmap($1::jsonb) as n`, [JSON.stringify(rows)]);
    await call([{ sleeper_id: '1', gsis_id: '00-0000001', pfr_id: 'AaaA01' }, { sleeper_id: '3', gsis_id: '00-0000003', pfr_id: null }]);
    await call([{ sleeper_id: '2', gsis_id: '00-0000001', pfr_id: 'BbbB01' }]); // gsis moves 1 -> 2
    const r = await db.query<{ sleeper_id: string; gsis_id: string | null; pfr_id: string | null }>(
      `select sleeper_id, gsis_id, pfr_id from players order by sleeper_id`);
    expect(r.rows).toEqual([
      { sleeper_id: '1', gsis_id: null, pfr_id: 'AaaA01' },
      { sleeper_id: '2', gsis_id: '00-0000001', pfr_id: 'BbbB01' },
      { sleeper_id: '3', gsis_id: '00-0000003', pfr_id: null },
    ]);
  });

  it('is not callable by signed-in users', async () => {
    await asUser(U1, async () => {
      await expect(db.query(`select apply_player_idmap('[]'::jsonb)`)).rejects.toThrow(/permission denied/i);
    });
  });
});

describe('data api grants (migration 0003)', () => {
  const asRole = async (role: string, fn: () => Promise<void>) => {
    await db.exec(`set role ${role};`);
    try { await fn(); } finally { await db.exec('reset role;'); }
  };

  it('service_role can write sync_runs and call the id-map function', async () => {
    await asRole('service_role', async () => {
      await db.exec(`insert into sync_runs (source, status) values ('fantasycalc', 'running')`);
      expect((await db.query(`select 1 from sync_runs`)).rows.length).toBeGreaterThan(0);
      await db.query(`select apply_player_idmap('[]'::jsonb)`);
    });
  });

  it('anon gets no access to any app table', async () => {
    await asRole('anon', async () => {
      await expect(db.query(`select 1 from players`)).rejects.toThrow(/permission denied/i);
      await expect(db.query(`select 1 from leagues`)).rejects.toThrow(/permission denied/i);
    });
  });
});

describe('row level security', () => {
  const fmt = JSON.stringify({ is_dynasty: false, num_qbs: 1, num_teams: 12, ppr: 1, tep: 'none' });
  let leagueOfU1 = '';

  it('lets a user create and read only their own leagues and rosters', async () => {
    await asUser(U1, async () => {
      const l = await db.query<{ id: string }>(
        `insert into leagues (user_id, sleeper_league_id, season, name, detected_format) values ('${U1}', 'L1', 2026, 'Mine', '${fmt}') returning id`);
      leagueOfU1 = l.rows[0].id;
      await db.exec(`insert into league_rosters (league_id, sleeper_roster_id) values ('${leagueOfU1}', 1)`);
    });
    await asUser(U2, async () => {
      expect((await db.query(`select 1 from leagues`)).rows).toHaveLength(0);
      expect((await db.query(`select 1 from league_rosters`)).rows).toHaveLength(0);
      // cannot write into someone else's league
      await expect(db.exec(`insert into league_rosters (league_id, sleeper_roster_id) values ('${leagueOfU1}', 2)`))
        .rejects.toThrow(/row-level security/i);
      // cannot claim a league as another user
      await expect(db.exec(`insert into leagues (user_id, sleeper_league_id, season, name, detected_format) values ('${U1}', 'L2', 2026, 'x', '${fmt}')`))
        .rejects.toThrow(/row-level security/i);
    });
    await asUser(U1, async () => {
      expect((await db.query(`select 1 from leagues`)).rows).toHaveLength(1);
      expect((await db.query(`select 1 from league_rosters`)).rows).toHaveLength(1);
    });
  });

  it('shared reference tables are readable but not writable by users', async () => {
    await asUser(U1, async () => {
      expect((await db.query(`select 1 from players`)).rows.length).toBeGreaterThan(0);
      expect((await db.query(`select 1 from fc_values_latest`)).rows.length).toBeGreaterThan(0);
      await expect(db.exec(`insert into players (sleeper_id, full_name) values ('999','Hacker')`)).rejects.toThrow(/permission denied|row-level security/i);
      await expect(db.exec(`update fc_values set value = 1`)).rejects.toThrow(/permission denied/i);
      expect((await db.query<{ value: number }>(`select value from fc_values where sleeper_id='4984' order by value`)).rows[0].value).toBe(9000);
    });
  });

  it('profiles: a user sees only their own row', async () => {
    await asUser(U2, async () => {
      expect((await db.query<{ display_name: string }>(`select display_name from profiles`)).rows).toEqual([{ display_name: 'b' }]);
    });
  });
});
