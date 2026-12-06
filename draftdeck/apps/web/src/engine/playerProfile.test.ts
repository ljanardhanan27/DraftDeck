import { describe, expect, it } from 'vitest';
import brawlerRolesData from '../data/brawler_roles.json';
import type { BrawlerStaticMeta, PlayerProfile } from '../types/draft';
import { inferPlaystyles, withInferredPlaystyles } from './playerProfile';

const brawlers = Object.fromEntries(
  (brawlerRolesData as BrawlerStaticMeta[]).map((brawler) => [brawler.id, brawler])
);

function makeProfile(roster: PlayerProfile['roster']): PlayerProfile {
  return {
    tag: '#TEST',
    name: 'Tester',
    trophies: 1000,
    fetchedAt: '2026-12-05T00:00:00Z',
    inferredPlaystyles: [],
    roster,
  };
}

function rosterEntry(trophies: number) {
  return {
    power: 11,
    trophies,
    hasGadget: true,
    hasStarPower: true,
    hasHypercharge: true,
  };
}

describe('inferPlaystyles', () => {
  it('returns the top two trophy-weighted playstyles', () => {
    const profile = makeProfile({
      16000015: rosterEntry(1200), // Piper: POKE, BURST
      16000043: rosterEntry(800), // Edgar: AGGRO, BURST
      16000061: rosterEntry(400), // Gus: SUPPORT, POKE
    });

    // BURST = 1200 + 800, POKE = 1200 + 400 -> BURST, POKE
    expect(inferPlaystyles(profile, brawlers)).toEqual(['BURST', 'POKE']);
  });

  it('ignores unknown brawler ids and empty rosters', () => {
    expect(inferPlaystyles(makeProfile({}), brawlers)).toEqual([]);
    expect(
      inferPlaystyles(makeProfile({ 99999999: rosterEntry(5000) }), brawlers)
    ).toEqual([]);
  });

  it('only considers the highest-trophy topN brawlers', () => {
    const profile = makeProfile({
      16000015: rosterEntry(1200), // Piper: POKE, BURST
      16000043: rosterEntry(100), // Edgar: AGGRO, BURST
    });

    // Only Piper is considered; POKE wins the tie-break over BURST.
    expect(inferPlaystyles(profile, brawlers, 1)).toEqual(['POKE', 'BURST']);
  });
});

describe('withInferredPlaystyles', () => {
  it('returns a copy with inferredPlaystyles filled in', () => {
    const profile = makeProfile({
      16000015: rosterEntry(1200),
      16000043: rosterEntry(800),
    });

    const result = withInferredPlaystyles(profile, brawlers);
    expect(result).not.toBe(profile);
    expect(result.inferredPlaystyles).toEqual(['BURST', 'POKE']);
    expect(result.roster).toBe(profile.roster);
  });
});
