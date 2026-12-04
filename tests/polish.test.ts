import { describe, expect, it } from 'vitest';
import { DEFAULT_JERSEY, JERSEYS, jerseyById, nextJersey, shade } from '../src/components/field/jerseys';
import { DEFAULT_PREFS, parsePrefs } from '../src/lib/prefs';
import { MASTER_VOLUME, SFX, sfxDuration, type Sfx } from '../src/lib/sfx';

describe('jerseys', () => {
  it('has unique ids and valid colours', () => {
    expect(new Set(JERSEYS.map((j) => j.id)).size).toBe(JERSEYS.length);
    for (const j of JERSEYS) for (const t of j.teams) for (const c of [t.jersey, t.jerseyDark, t.helmet, t.pants]) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('shades darker without changing the hue order', () => {
    expect(shade('#ff8000', 0.5)).toBe('#804000');
    expect(shade('#000000', 0.5)).toBe('#000000');
    expect(shade('#ffffff', 2)).toBe('#ffffff');
  });
  it('the two teams in a set look different', () => {
    for (const j of JERSEYS) expect(j.teams[0].jersey).not.toBe(j.teams[1].jersey);
  });
  it('cycles through every preset and wraps around', () => {
    let id = DEFAULT_JERSEY;
    const seen = new Set<string>();
    for (let i = 0; i < JERSEYS.length; i++) {
      seen.add(id);
      id = nextJersey(id);
    }
    expect(seen.size).toBe(JERSEYS.length);
    expect(id).toBe(DEFAULT_JERSEY);
  });
  it('falls back to the classic set for an unknown id', () => {
    expect(jerseyById('nope').id).toBe(DEFAULT_JERSEY);
    expect(jerseyById(null).id).toBe(DEFAULT_JERSEY);
  });
});

describe('parsePrefs', () => {
  it('defaults to sound off and the classic jerseys', () => {
    expect(DEFAULT_PREFS).toEqual({ sound: false, jersey: DEFAULT_JERSEY });
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('')).toEqual(DEFAULT_PREFS);
  });
  it('keeps valid stored choices', () => {
    expect(parsePrefs(JSON.stringify({ sound: true, jersey: 'pine' }))).toEqual({ sound: true, jersey: 'pine' });
  });
  it('ignores junk and unknown values', () => {
    expect(parsePrefs('{not json')).toEqual(DEFAULT_PREFS);
    expect(parsePrefs(JSON.stringify({ sound: 'yes', jersey: 'hacked' }))).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('null')).toEqual(DEFAULT_PREFS);
  });
});

describe('sound effects', () => {
  const kinds = Object.keys(SFX) as Sfx[];
  it('every note is playable', () => {
    for (const k of kinds) {
      expect(SFX[k].length).toBeGreaterThan(0);
      for (const n of SFX[k]) {
        expect(n.freq).toBeGreaterThan(20);
        expect(n.freq).toBeLessThan(5000);
        expect(n.dur).toBeGreaterThan(0);
        expect(n.at).toBeGreaterThanOrEqual(0);
        expect(n.vol).toBeGreaterThan(0);
        expect(n.vol).toBeLessThanOrEqual(1);
      }
    }
  });
  it('keeps button sounds short and the fanfare longest, and the master volume gentle', () => {
    expect(sfxDuration('click')).toBeLessThan(0.1);
    expect(sfxDuration('touchdown')).toBeGreaterThan(sfxDuration('confirm'));
    expect(sfxDuration('touchdown')).toBeLessThan(2);
    expect(MASTER_VOLUME).toBeLessThanOrEqual(0.15);
  });
});
