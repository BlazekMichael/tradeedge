import { describe, expect, it } from 'vitest';
import {
  applyOverride,
  detectFormat,
  fantasyCalcQuery,
  formatKey,
  selectActiveFormats,
  tepFromBonus,
} from '@/lib/format';
import type { ScoringFormatRow } from '@/lib/types';
import { xfpForFormat, fpForFormat } from '@/lib/xfp';
import { seasonFromDate } from '@/lib/season';

describe('detectFormat', () => {
  it('detects a 12-team dynasty superflex full-PPR league', () => {
    const { format, approximated } = detectFormat({
      settings: { type: 2, num_teams: 12 },
      roster_positions: ['QB', 'RB', 'RB', 'WR', 'WR', 'TE', 'FLEX', 'SUPER_FLEX', 'BN'],
      scoring_settings: { rec: 1 },
    });
    expect(format).toEqual({ is_dynasty: true, num_qbs: 2, num_teams: 12, ppr: 1, tep: 'none' });
    expect(approximated).toEqual([]);
  });

  it('treats keeper as redraft and 2 QB slots as superflex', () => {
    const { format } = detectFormat({
      settings: { type: 1, num_teams: 10 },
      roster_positions: ['QB', 'QB', 'RB', 'WR', 'TE'],
      scoring_settings: { rec: 0.5 },
    });
    expect(format).toMatchObject({ is_dynasty: false, num_qbs: 2, num_teams: 10, ppr: 0.5 });
  });

  it('snaps unsupported team counts and flags them', () => {
    const d16 = detectFormat({ settings: { type: 0, num_teams: 16 }, scoring_settings: { rec: 1 } });
    expect(d16.format.num_teams).toBe(14);
    expect(d16.approximated).toContain('num_teams');
    expect(detectFormat({ settings: { num_teams: 11 } }).format.num_teams).toBe(12); // tie -> larger
    expect(detectFormat({ settings: { num_teams: 6 } }).format.num_teams).toBe(8);
  });

  it('maps TE premium and defaults sparse leagues sanely', () => {
    expect(tepFromBonus(0)).toBe('none');
    expect(tepFromBonus(0.5)).toBe('te+');
    expect(tepFromBonus(1)).toBe('te++');
    expect(detectFormat({ scoring_settings: { rec: 1, bonus_rec_te: 0.5 } }).format.tep).toBe('te+');
    expect(detectFormat({}).format).toEqual({ is_dynasty: false, num_qbs: 1, num_teams: 12, ppr: 0, tep: 'none' });
  });
});

describe('overrides and query', () => {
  const detected = detectFormat({ settings: { type: 0, num_teams: 12 }, scoring_settings: { rec: 1 } }).format;

  it('merges overrides over detection and normalizes them', () => {
    expect(applyOverride(detected, { is_dynasty: true }).is_dynasty).toBe(true);
    expect(applyOverride(detected, { num_teams: 16 as any }).num_teams).toBe(14);
    expect(applyOverride(detected, null)).toEqual(detected);
    expect(applyOverride(detected, { ppr: undefined }).ppr).toBe(1);
  });

  it('builds the FantasyCalc query; tep only when set', () => {
    expect(fantasyCalcQuery(detected).toString()).toBe('isDynasty=false&numQbs=1&numTeams=12&ppr=1');
    expect(fantasyCalcQuery({ ...detected, ppr: 0.5, tep: 'te+' }).toString()).toBe(
      'isDynasty=false&numQbs=1&numTeams=12&ppr=0.5&tep=te%2B',
    );
  });
});

describe('selectActiveFormats', () => {
  // build the full 144-row table the migration seeds
  const all: ScoringFormatRow[] = [];
  let id = 1;
  for (const is_dynasty of [true, false])
    for (const num_qbs of [1, 2] as const)
      for (const num_teams of [8, 10, 12, 14] as const)
        for (const ppr of [0, 0.5, 1] as const)
          for (const tep of ['none', 'te+', 'te++'] as const)
            all.push({ id: id++, is_dynasty, num_qbs, num_teams, ppr, tep });

  it('always includes the 2 public defaults', () => {
    const rows = selectActiveFormats([], all);
    expect(rows.map(formatKey).sort()).toEqual(['d0_q1_t12_p1_none', 'd1_q1_t12_p1_none']);
  });

  it('adds each league format plus its redraft/dynasty twin, deduped', () => {
    const league = {
      detected_format: { is_dynasty: true, num_qbs: 2, num_teams: 10, ppr: 0.5, tep: 'none' } as const,
      format_override: null,
    };
    const rows = selectActiveFormats([league, league], all);
    expect(rows).toHaveLength(4);
    expect(rows.map(formatKey)).toContain('d0_q2_t10_p0.5_none');
  });

  it('honours format_override when choosing what to fetch', () => {
    const rows = selectActiveFormats(
      [
        {
          detected_format: { is_dynasty: false, num_qbs: 1, num_teams: 12, ppr: 1, tep: 'none' },
          format_override: { num_qbs: 2 },
        },
      ],
      all,
    );
    expect(rows.map(formatKey)).toContain('d0_q2_t12_p1_none');
  });
});

describe('xFP format adjustment', () => {
  const wr = { position: 'WR' as const, tep: 'none' as const };
  it('is a no-op for full PPR', () => expect(xfpForFormat(15, 5, { ...wr, ppr: 1 })).toBe(15));
  it('removes reception points for half and zero PPR', () => {
    expect(xfpForFormat(15, 5, { ...wr, ppr: 0.5 })).toBeCloseTo(12.5);
    expect(xfpForFormat(15, 5, { ...wr, ppr: 0 })).toBeCloseTo(10);
  });
  it('adds TE premium for TEs only', () => {
    expect(xfpForFormat(10, 6, { position: 'TE', ppr: 1, tep: 'te+' })).toBeCloseTo(13);
    expect(xfpForFormat(10, 6, { position: 'WR', ppr: 1, tep: 'te+' })).toBe(10);
    expect(fpForFormat(12, 6, { position: 'TE', ppr: 0.5, tep: 'te++' })).toBeCloseTo(15);
  });
});

describe('seasonFromDate', () => {
  it('keeps Jan/Feb in the prior season', () => {
    expect(seasonFromDate(new Date('2026-11-24'))).toBe(2026);
    expect(seasonFromDate(new Date('2027-01-15'))).toBe(2026);
    expect(seasonFromDate(new Date('2027-03-02'))).toBe(2027);
  });
});
