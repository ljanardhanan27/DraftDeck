import { describe, expect, it } from 'vitest';
import type {
  BrawlerMapStat,
  BrawlerStaticMeta,
  MapStaticMeta,
  MetaSnapshot,
  PlayerProfile,
} from '../types/draft';
import {
  getSTierByMap,
  recommendUpgrades,
  sTierMetaScore,
} from './upgradeAdvisor';

function makeMap(id: number, name: string, activeInRanked = true): MapStaticMeta {
  return {
    id,
    name,
    mode: 'knockout',
    activeInRanked,
    traits: { openness: 3, bushDensity: 2, wallDensity: 4, waterPresence: 1 },
  };
}

const MAPS: Record<number, MapStaticMeta> = {
  100: makeMap(100, 'Alpha Arena'),
  101: makeMap(101, 'Beta Bowl'),
  102: makeMap(102, 'Gamma Grounds'),
  103: makeMap(103, 'Retired Ruins', false),
  104: makeMap(104, 'Delta Dome'),
};

function makeBrawler(id: number, name: string): BrawlerStaticMeta {
  return {
    id,
    name,
    archetypes: ['DAMAGE_DEALER'],
    preferredLane: 'FLEX',
    playstyles: ['POKE'],
    skillFloor: 2,
    hasWallbreak: false,
    hasAntiAggro: false,
    hasBushScout: false,
    blindPickSafety: 0.5,
  };
}

const BRAWLERS: Record<number, BrawlerStaticMeta> = Object.fromEntries(
  Array.from({ length: 9 }, (_, index) => {
    const id = index + 1;
    return [id, makeBrawler(id, `Brawler ${id}`)];
  })
);

function stats(...entries: Array<[number, number, number]>): BrawlerMapStat[] {
  return entries.map(([brawlerId, winRate, pickRate]) => ({
    brawlerId,
    winRate,
    pickRate,
    games: 100,
  }));
}

const SNAPSHOT: MetaSnapshot = {
  schemaVersion: 1,
  generatedAt: '2026-12-06T00:00:00.000Z',
  patchDate: '2026-12-01',
  totalMatchesAnalyzed: 5000,
  mapMeta: {
    '100': {
      LOW: [],
      MID: [],
      HIGH: stats(
        [99, 0.9, 0.5], // Unknown brawler: must never be selected.
        [1, 0.65, 0.2],
        [2, 0.62, 0.18],
        [3, 0.6, 0.15],
        [4, 0.5, 0.04],
        [5, 0.5, 0.04],
        [6, 0.5, 0.04],
        [7, 0.5, 0.04],
        [8, 0.5, 0.04]
      ),
    },
    '101': {
      LOW: [],
      MID: [],
      HIGH: stats([2, 0.64, 0.2], [4, 0.6, 0.15], [5, 0.54, 0.1], [1, 0.5, 0.04]),
    },
    '102': {
      LOW: [],
      MID: [],
      HIGH: stats([2, 0.66, 0.2], [4, 0.62, 0.15], [6, 0.54, 0.1], [1, 0.5, 0.04]),
    },
    '103': {
      LOW: [],
      MID: [],
      HIGH: stats([9, 0.8, 0.3], [1, 0.5, 0.04]),
    },
    '104': {
      LOW: [],
      MID: [],
      HIGH: stats([2, 0.7, 0.2], [7, 0.54, 0.1], [8, 0.54, 0.1], [1, 0.5, 0.04]),
    },
  },
  counters: {},
  synergies: {},
};

function entry(power: number) {
  return {
    power,
    trophies: 800,
    hasGadget: true,
    hasStarPower: true,
    hasHypercharge: false,
  };
}

const PROFILE: PlayerProfile = {
  tag: '#TEST',
  name: 'Test Player',
  trophies: 20000,
  fetchedAt: '2026-12-06T00:00:00.000Z',
  inferredPlaystyles: [],
  roster: {
    1: entry(11),
    2: entry(10),
    3: entry(9),
    4: entry(8),
    5: entry(10),
    6: entry(11),
    7: entry(8),
    8: entry(11),
    9: entry(10),
  },
};

describe('sTierMetaScore', () => {
  it('matches the draft engine map meta weighting', () => {
    expect(sTierMetaScore({ brawlerId: 1, winRate: 0.6, pickRate: 0.1, games: 100 })).toBeCloseTo(
      0.5 + 0.1 * 3.2 + 0.04
    );
  });
});

describe('getSTierByMap', () => {
  it('returns the top-3 known brawlers for active maps only', () => {
    const entries = getSTierByMap(SNAPSHOT, MAPS, BRAWLERS);

    expect(entries.map((entry) => entry.mapId)).toEqual([100, 101, 102, 104]);
    expect(entries[0]!.brawlers.map((brawler) => brawler.brawlerId)).toEqual([1, 2, 3]);
    expect(entries[3]!.brawlers.map((brawler) => brawler.brawlerId)).toEqual([2, 7, 8]);
  });

  it('excludes the inactive map even when it has strong stats', () => {
    const entries = getSTierByMap(SNAPSHOT, MAPS, BRAWLERS);
    expect(entries.some((entry) => entry.mapId === 103)).toBe(false);
  });

  it('is deterministic', () => {
    expect(getSTierByMap(SNAPSHOT, MAPS, BRAWLERS)).toEqual(
      getSTierByMap(SNAPSHOT, MAPS, BRAWLERS)
    );
  });
});

describe('recommendUpgrades', () => {
  it('ranks by maps unlocked, then strength, then upgrade gap', () => {
    const recommendations = recommendUpgrades(PROFILE, SNAPSHOT, BRAWLERS, MAPS);

    expect(recommendations.map((recommendation) => recommendation.brawlerId)).toEqual([
      2, 4, 3, 7, 5,
    ]);
    expect(recommendations[0]).toMatchObject({
      brawlerId: 2,
      currentPower: 10,
      targetPower: 11,
      mapsUnlocked: 4,
    });
    expect(recommendations[0]!.mapNames).toEqual([
      'Alpha Arena',
      'Beta Bowl',
      'Gamma Grounds',
      'Delta Dome',
    ]);
    expect(recommendations[0]!.reason).toContain('S-tier on 4 active Ranked maps');
  });

  it('honours the requested limit', () => {
    const recommendations = recommendUpgrades(PROFILE, SNAPSHOT, BRAWLERS, MAPS, 2);
    expect(recommendations.map((recommendation) => recommendation.brawlerId)).toEqual([2, 4]);
  });

  it('excludes Power 11 brawlers, unowned brawlers, and non-S-tier brawlers', () => {
    const ids = recommendUpgrades(PROFILE, SNAPSHOT, BRAWLERS, MAPS).map(
      (recommendation) => recommendation.brawlerId
    );

    expect(ids).not.toContain(1); // Power 11.
    expect(ids).not.toContain(6); // Power 11.
    expect(ids).not.toContain(8); // Power 11.
    expect(ids).not.toContain(9); // Only S-tier on the inactive map.
    expect(ids).not.toContain(10); // Not owned / not S-tier.
  });

  it('returns an empty list when every S-tier brawler is maxed', () => {
    const maxed: PlayerProfile = {
      ...PROFILE,
      roster: {
        1: entry(11),
        2: entry(11),
        3: entry(11),
        4: entry(11),
        5: entry(11),
        6: entry(11),
        7: entry(11),
        8: entry(11),
      },
    };

    expect(recommendUpgrades(maxed, SNAPSHOT, BRAWLERS, MAPS)).toEqual([]);
  });

  it('prefers the lower-power brawler when coverage and strength tie', () => {
    const recommendations = recommendUpgrades(PROFILE, SNAPSHOT, BRAWLERS, MAPS);
    const seven = recommendations.find((recommendation) => recommendation.brawlerId === 7)!;
    const five = recommendations.find((recommendation) => recommendation.brawlerId === 5)!;

    expect(seven.currentPower).toBeLessThan(five.currentPower);
    expect(recommendations.indexOf(seven)).toBeLessThan(recommendations.indexOf(five));
  });
});
