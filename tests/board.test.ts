import { describe, expect, it } from 'vitest';
import { clip, pages, recordText } from '../src/lib/board';

describe('scoreboard helpers', () => {
  it('formats records', () => {
    expect(recordText(8, 3, 0)).toBe('8-3');
    expect(recordText(6, 5, 1)).toBe('6-5-1');
    expect(recordText(null, null, null)).toBe('—');
  });
  it('pages rows two at a time', () => {
    expect(pages([1, 2, 3, 4, 5])).toEqual([[1, 2], [3, 4], [5]]);
    expect(pages([])).toEqual([]);
  });
  it('clips long names', () => {
    expect(clip('Short')).toBe('Short');
    expect(clip('The Very Long Dynasty League Name', 12)).toHaveLength(12);
    expect(clip('The Very Long Dynasty League Name', 12).endsWith('…')).toBe(true);
  });
});
