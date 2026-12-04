import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';

describe('saved trades and strategy (as a signed-in user)', () => {
  let db: PGlite;
  let league1 = '';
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
    await db.exec('set role service_role');
    const r = await db.query<{ id: string }>(
      `insert into leagues (user_id, sleeper_league_id, season, name, detected_format) values ($1,'1',2026,'L1','{}') returning id`, [U1]);
    league1 = r.rows[0].id;
    await db.exec('reset role');
  });
  afterAll(async () => db.close());

  const as = async (uid: string, fn: () => Promise<void>) => {
    await db.exec(`select set_config('request.jwt.claim.sub','${uid}',false); set role authenticated;`);
    try { await fn(); } finally { await db.exec('reset role;'); }
  };

  it('owner saves, lists and deletes; other users see nothing and cannot write as someone else', async () => {
    let tradeId = '';
    await as(U1, async () => {
      const r = await db.query<{ id: string }>(
        `insert into saved_trades (user_id, league_id, partner_roster_id, give_ids, get_ids, value_delta_pct, rationale)
         values ($1,$2,3,$3,$4,-2.5,$5) returning id`,
        [U1, league1, ['100', '200'], ['300'], JSON.stringify({ for_you: ['a'], for_them: ['b'] })]);
      tradeId = r.rows[0].id;
      const list = await db.query<any>('select give_ids, get_ids, value_delta_pct from saved_trades');
      expect(list.rows).toHaveLength(1);
      expect(list.rows[0].give_ids).toEqual(['100', '200']);
    });
    await as(U2, async () => {
      expect((await db.query('select 1 from saved_trades')).rows).toHaveLength(0);
      await expect(db.query(
        `insert into saved_trades (user_id, league_id, partner_roster_id, give_ids, get_ids) values ($1,$2,3,'{1}','{2}')`, [U1, league1])).rejects.toThrow();
      await db.query('delete from saved_trades where id = $1', [tradeId]);
    });
    await as(U1, async () => {
      expect((await db.query('select 1 from saved_trades where id = $1', [tradeId])).rows).toHaveLength(1); // U2's delete did nothing
      await db.query('delete from saved_trades where id = $1', [tradeId]);
      expect((await db.query('select 1 from saved_trades')).rows).toHaveLength(0);
    });
  });

  it('saved trade status defaults to idea, can be moved by the owner only, and rejects unknown values', async () => {
    let id = '';
    await as(U1, async () => {
      const r = await db.query<{ id: string; status: string; snapshot: unknown }>(
        `insert into saved_trades (user_id, league_id, partner_roster_id, give_ids, get_ids, snapshot)
         values ($1,$2,3,'{1}','{2}',$3) returning id, status, snapshot`, [U1, league1, JSON.stringify({ values: { '1': 100, '2': 90 } })]);
      id = r.rows[0].id;
      expect(r.rows[0].status).toBe('idea');
      expect((r.rows[0].snapshot as any).values['1']).toBe(100);
      await db.query(`update saved_trades set status = 'proposed', status_updated_at = now() where id = $1`, [id]);
      expect((await db.query<any>('select status from saved_trades where id = $1', [id])).rows[0].status).toBe('proposed');
      await expect(db.query(`update saved_trades set status = 'maybe' where id = $1`, [id])).rejects.toThrow();
    });
    await as(U2, async () => {
      await db.query(`update saved_trades set status = 'accepted' where id = $1`, [id]); // RLS hides the row: no effect
    });
    await as(U1, async () => {
      expect((await db.query<any>('select status from saved_trades where id = $1', [id])).rows[0].status).toBe('proposed');
      await db.query('delete from saved_trades where id = $1', [id]);
    });
  });

  it('roster snapshots belong to their owner and cannot be written for someone else', async () => {
    await as(U1, async () => {
      await db.query(`insert into roster_snapshots (league_id, user_id, players) values ($1,$2,$3)`, [league1, U1, JSON.stringify({ '1': { t: 'buy', v: 100 } })]);
      expect((await db.query('select 1 from roster_snapshots')).rows).toHaveLength(1);
    });
    await as(U2, async () => {
      expect((await db.query('select 1 from roster_snapshots')).rows).toHaveLength(0);
      await expect(db.query(`insert into roster_snapshots (league_id, user_id, players) values ($1,$2,'{}')`, [league1, U2])).rejects.toThrow(); // not their league
      await expect(db.query(`insert into roster_snapshots (league_id, user_id, players) values ($1,$2,'{}')`, [league1, U1])).rejects.toThrow(); // not their user id
      await db.query('delete from roster_snapshots'); // RLS hides the row: no effect
    });
    await as(U1, async () => {
      expect((await db.query('select 1 from roster_snapshots')).rows).toHaveLength(1);
      await db.query('delete from roster_snapshots');
    });
  });

  it('trade block is private, unique per asset, and cannot be written for another user', async () => {
    await as(U1, async () => {
      await db.query(`insert into trade_block (league_id, user_id, asset_id) values ($1,$2,'4046')`, [league1, U1]);
      await expect(db.query(`insert into trade_block (league_id, user_id, asset_id) values ($1,$2,'4046')`, [league1, U1])).rejects.toThrow();
      expect((await db.query('select 1 from trade_block')).rows).toHaveLength(1);
    });
    await as(U2, async () => {
      expect((await db.query('select 1 from trade_block')).rows).toHaveLength(0);
      await expect(db.query(`insert into trade_block (league_id, user_id, asset_id) values ($1,$2,'1')`, [league1, U2])).rejects.toThrow();
      await db.query('delete from trade_block');
    });
    await as(U1, async () => {
      expect((await db.query('select 1 from trade_block')).rows).toHaveLength(1);
      await db.query('delete from trade_block');
    });
  });

  it('strategy override accepts the three values and null, and rejects anything else', async () => {
    await as(U1, async () => {
      for (const v of ['contender', 'fringe', 'rebuilder']) {
        await db.query('update leagues set strategy_override = $1 where id = $2', [v, league1]);
      }
      await db.query('update leagues set strategy_override = null where id = $1', [league1]);
      await expect(db.query(`update leagues set strategy_override = 'tank' where id = $1`, [league1])).rejects.toThrow();
    });
  });

  it('shared value data the engine reads is visible to signed-in users', async () => {
    await as(U1, async () => {
      for (const t of ['players', 'fc_values_latest', 'player_scores']) {
        await expect(db.query(`select 1 from ${t} limit 1`)).resolves.toBeDefined();
      }
    });
  });
});
