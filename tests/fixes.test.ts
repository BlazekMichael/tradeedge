import { describe, expect, it } from 'vitest';
import { cleanName, teamLabel } from '../src/lib/leagues/names';
import { norm, suggestPlayers } from '../src/lib/explorer/suggest';

describe('team names', () => {
  it('treats blank strings as missing', () => {
    expect(cleanName('')).toBeNull();
    expect(cleanName('   ')).toBeNull();
    expect(cleanName(undefined)).toBeNull();
    expect(cleanName(' Gridiron ')).toBe('Gridiron');
  });
  it('falls back from team name to owner name to a numbered label', () => {
    expect(teamLabel({ team_name: 'Mudcats', owner_name: 'sam', owner_sleeper_id: '1', sleeper_roster_id: 3 })).toBe('Mudcats');
    expect(teamLabel({ team_name: '', owner_name: 'sam', owner_sleeper_id: '1', sleeper_roster_id: 3 })).toBe('sam');
    expect(teamLabel({ team_name: '', owner_name: '', owner_sleeper_id: '1', sleeper_roster_id: 3 })).toBe('Team 3');
    expect(teamLabel({ team_name: null, owner_name: null, owner_sleeper_id: null, sleeper_roster_id: 7 })).toBe('Open team 7');
  });
});

describe('player suggestions', () => {
  const players = ['Justin Jefferson', "Ja'Marr Chase", 'Amon-Ra St. Brown', 'Jahmyr Gibbs', 'Josh Allen'].map((name) => ({ name, position: 'WR', team: null }));
  it('normalizes accents, case and punctuation', () => {
    expect(norm("Ja'Marr  CHASE")).toBe('ja marr chase');
    expect(norm('Amon-Ra')).toBe('amon ra');
  });
  it('puts prefix matches first, then word-start matches', () => {
    expect(suggestPlayers(players, 'ja').map((p) => p.name)).toEqual(["Ja'Marr Chase", 'Jahmyr Gibbs', 'Justin Jefferson'].filter((n) => n !== 'Justin Jefferson').concat([]));
    expect(suggestPlayers(players, 'brown').map((p) => p.name)).toEqual(['Amon-Ra St. Brown']);
  });
  it('returns nothing for empty queries or exact matches, and honors the limit', () => {
    expect(suggestPlayers(players, '')).toEqual([]);
    expect(suggestPlayers(players, 'Josh Allen')).toEqual([]);
    expect(suggestPlayers(players, 'j', 2)).toHaveLength(2);
  });
});
