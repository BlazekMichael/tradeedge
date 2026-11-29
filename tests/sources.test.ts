import { afterEach, describe, expect, it } from 'vitest';
import { parseFantasyCalc } from '@/lib/sources/fantasycalc';
import { isRefreshAllowed, nextAllowedAt, FC_MIN_INTERVAL_MS } from '@/lib/ingest/fantasycalc';
import { toPlayerRows } from '@/lib/ingest/sleeperPlayers';
import { parseIdPairs } from '@/lib/ingest/idmap';
import { isAdminAuthorized, isCronAuthorized } from '@/lib/auth/secrets';

describe('parseFantasyCalc', () => {
  const item = (id: number, sleeperId: string | null, extra: object = {}) => ({
    player: { id, name: `P${id}`, sleeperId, position: 'WR', maybeAge: 24.5, ...extra },
    value: 5000.4, overallRank: id, positionRank: id, trend30Day: -200, redraftValue: 4000,
  });

  it('parses players, keys picks separately and skips unjoinable rows', () => {
    const { rows, skipped } = parseFantasyCalc([
      item(1, '4984'),
      item(2, 4985 as any),
      item(3, null), // no sleeper id: cannot join
      item(4, '4984'), // duplicate sleeper id
      { player: { id: 99, name: '2027 Pick 1.01', position: 'PICK' }, value: 7000 },
      { player: { id: 5, name: 'X', sleeperId: '1' } }, // no value
    ]);
    expect(rows.map((r) => r.sleeper_id)).toEqual(['4984', '4985', 'pick:99']);
    expect(rows[0]).toMatchObject({ value: 5000, trend_30_day: -200, redraft_value: 4000, maybe_age: 24.5, is_pick: false });
    expect(rows[2]).toMatchObject({ is_pick: true, position: 'PICK' });
    expect(skipped).toBe(3);
  });

  it('tolerates a wrapped response and rejects garbage', () => {
    expect(parseFantasyCalc({ players: [item(1, '1')] }).rows).toHaveLength(1);
    expect(() => parseFantasyCalc({ error: 'nope' })).toThrow(/shape/);
  });
});

describe('FantasyCalc 3-hour rule', () => {
  const t0 = new Date('2026-11-24T12:00:00Z');
  it('allows the first fetch and blocks anything under 3h', () => {
    expect(isRefreshAllowed(null, t0)).toBe(true);
    expect(isRefreshAllowed(t0, new Date(t0.getTime() + FC_MIN_INTERVAL_MS - 1))).toBe(false);
    expect(isRefreshAllowed(t0, new Date(t0.getTime() + FC_MIN_INTERVAL_MS))).toBe(true);
    expect(nextAllowedAt(t0)!.toISOString()).toBe('2026-11-24T15:00:00.000Z');
  });
});

describe('toPlayerRows', () => {
  it('keeps skill/K/DEF, drops others, and never writes gsis/pfr ids', () => {
    const rows = toPlayerRows({
      '4984': { player_id: '4984', full_name: 'Josh Allen', position: 'QB', team: 'BUF', age: 30, birth_date: '1996-05-21', search_rank: 3.0, status: 'Active' },
      '1': { player_id: '1', first_name: 'Some', last_name: 'Lineman', position: 'OL' },
      CAR: { player_id: 'CAR', first_name: 'Carolina', last_name: 'Panthers', position: 'DEF', team: 'CAR' },
      '9': { player_id: '9', position: 'WR' }, // no name
      '8': { player_id: '8', full_name: 'Bad Date', position: 'WR', birth_date: 'unknown' },
    } as any) as any[];
    expect(rows.map((r) => r.sleeper_id).sort()).toEqual(['4984', '8', 'CAR']);
    expect(rows.find((r) => r.sleeper_id === '8').birth_date).toBeNull();
    expect(rows[0]).not.toHaveProperty('gsis_id');
    expect(rows[0]).not.toHaveProperty('pfr_id');
  });
});

describe('parseIdPairs', () => {
  it('validates ids and removes duplicates in both directions', () => {
    const pairs = parseIdPairs([
      { sleeper_id: '4984', gsis_id: '00-0034857', pfr_id: 'AlleJo02' },
      { sleeper_id: '4984', gsis_id: '00-0099999', pfr_id: '' }, // dup sleeper
      { sleeper_id: '777', gsis_id: '00-0034857', pfr_id: '' }, // dup gsis
      { sleeper_id: 'NA', gsis_id: '00-0000001', pfr_id: '' },
      { sleeper_id: '12', gsis_id: 'NA', pfr_id: '' },
      { sleeper_id: '13', gsis_id: 'bad-id', pfr_id: '' },
      { sleeper_id: '14', gsis_id: '00-0000014', pfr_id: 'NA' },
    ]);
    expect(pairs).toEqual([
      { sleeper_id: '4984', gsis_id: '00-0034857', pfr_id: 'AlleJo02' },
      { sleeper_id: '14', gsis_id: '00-0000014', pfr_id: null },
    ]);
  });
});

describe('route secrets', () => {
  const OLD = { ...process.env };
  afterEach(() => { process.env = { ...OLD }; });
  const req = (h: Record<string, string>) => new Request('http://x/api', { headers: h });

  it('cron: requires the exact bearer token and fails closed without a secret', () => {
    delete process.env.CRON_SECRET;
    expect(isCronAuthorized(req({ authorization: 'Bearer anything' }))).toBe(false);
    process.env.CRON_SECRET = 's3cret';
    expect(isCronAuthorized(req({ authorization: 'Bearer s3cret' }))).toBe(true);
    expect(isCronAuthorized(req({ authorization: 'Bearer s3cre' }))).toBe(false);
    expect(isCronAuthorized(req({}))).toBe(false);
  });

  it('admin: x-admin-secret header, independent from the cron secret', () => {
    delete process.env.ADMIN_SECRET;
    expect(isAdminAuthorized(req({ 'x-admin-secret': '' }))).toBe(false);
    process.env.ADMIN_SECRET = 'adm';
    process.env.CRON_SECRET = 'cron';
    expect(isAdminAuthorized(req({ 'x-admin-secret': 'adm' }))).toBe(true);
    expect(isAdminAuthorized(req({ authorization: 'Bearer cron' }))).toBe(false);
  });
});
