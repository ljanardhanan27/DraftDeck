import { describe, expect, it } from 'vitest';
import type { MapStaticMeta } from '../types/draft';
import { getDraftCardFilename } from './exportDraftCard';

function makeMap(name: string): MapStaticMeta {
  return {
    id: 15000368,
    name,
    mode: 'knockout',
    activeInRanked: true,
    traits: { openness: 3, bushDensity: 2, wallDensity: 4, waterPresence: 1 },
  };
}

describe('getDraftCardFilename', () => {
  it('slugs the map name and stamps the UTC date', () => {
    expect(
      getDraftCardFilename(makeMap("Belle's Rock"), new Date('2026-12-06T23:59:59Z'))
    ).toBe('draftdeck-belle-s-rock-20261206.png');
  });

  it('has a safe fallback when the map name has no alphanumeric characters', () => {
    expect(getDraftCardFilename(makeMap('★★★'), new Date('2026-01-02T00:00:00Z'))).toBe(
      'draftdeck-draft-20260102.png'
    );
  });
});
