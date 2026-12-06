import { describe, expect, it } from 'vitest';
import brawlerRolesJson from '../data/brawler_roles.json';
import mapTraitsJson from '../data/map_traits.json';
import snapshotJson from '../../public/data/meta-snapshot.json';
import type {
  BrawlerStaticMeta,
  DraftState,
  MapStaticMeta,
  MetaSnapshot,
  PlayerProfile,
} from '../types/draft';
import {
  getCompVulnerabilities,
  getCurrentPickContext,
  getSnakePickOrder,
  recommendBans,
  recommendPicks,
} from './scorer';

const brawlers = Object.fromEntries(
  (brawlerRolesJson as BrawlerStaticMeta[]).map((b) => [b.id, b])
);
const maps = Object.fromEntries((mapTraitsJson as MapStaticMeta[]).map((m) => [m.id, m]));
const snapshot = snapshotJson as MetaSnapshot;

function makeState(overrides: Partial<DraftState> = {}): DraftState {
  return {
    mapId: 15000005, // Shooting Star
    format: 'RANKED_1221',
    firstPickTeam: 'BLUE',
    rankTier: 'HIGH',
    preferredPlaystyles: [],
    minPowerLevel: 11,
    hideUnderleveled: false,
    blueBans: [],
    redBans: [],
    bluePicks: [],
    redPicks: [],
    globalBans: [],
    ...overrides,
  };
}

describe('DraftEngine — Snake Order & Rules', () => {
  it('computes 1-2-2-1 snake order accurately for BLUE and RED first pick', () => {
    expect(getSnakePickOrder('BLUE')).toEqual(['BLUE', 'RED', 'RED', 'BLUE', 'BLUE', 'RED']);
    expect(getSnakePickOrder('RED')).toEqual(['RED', 'BLUE', 'BLUE', 'RED', 'RED', 'BLUE']);
  });

  it('never recommends banned or already picked brawlers (including cross-team duplicate bans)', () => {
    const state = makeState({
      blueBans: [16000015], // Piper
      redBans: [16000015, 16000079], // Piper (duplicate ban) + Angelo
      bluePicks: [16000061], // Gus
    });
    const recs = recommendPicks(state, snapshot, brawlers, maps);
    const ids = new Set(recs.map((r) => r.brawlerId));
    expect(ids.has(16000015)).toBe(false);
    expect(ids.has(16000079)).toBe(false);
    expect(ids.has(16000061)).toBe(false);
  });

  it('returns empty list when all 6 picks are locked', () => {
    const state = makeState({
      bluePicks: [16000015, 16000061, 16000046],
      redPicks: [16000079, 16000042, 16000021],
    });
    expect(getCurrentPickContext(state).activeTeam).toBeNull();
    expect(recommendPicks(state, snapshot, brawlers, maps)).toEqual([]);
  });
});

describe('DraftEngine — Pick-Order & Competitive Heuristics', () => {
  it('boosts 6th-pick Assassin when enemy team has zero anti-aggro', () => {
    // RED has 1st pick -> BLUE gets 6th (last) pick
    const state = makeState({
      mapId: 15000368, // Belle's Rock
      firstPickTeam: 'RED',
      redPicks: [16000046, 16000042, 16000040], // Belle, Byron, Amber -> ZERO anti-aggro!
      bluePicks: [16000061, 16000021], // Gus, Gene -> now slot 6 is BLUE
    });
    const ctx = getCurrentPickContext(state);
    expect(ctx.slot).toBe(6);
    expect(ctx.activeTeam).toBe('BLUE');

    const recs = recommendPicks(state, snapshot, brawlers, maps);
    const edgar = recs.find((r) => r.brawlerId === 16000043);
    expect(edgar).toBeDefined();
    expect(edgar!.breakdown.pickOrder).toBeGreaterThanOrEqual(90);
    expect(edgar!.reasons.some((r) => r.label.includes('Free Last Pick'))).toBe(true);
  });

  it('penalizes risky early picks (Edgar/Frank) on slot 1', () => {
    const state = makeState({ mapId: 15000005, firstPickTeam: 'BLUE' });
    const recs = recommendPicks(state, snapshot, brawlers, maps);
    const gus = recs.find((r) => r.brawlerId === 16000061)!;
    const edgar = recs.find((r) => r.brawlerId === 16000043)!;
    expect(gus.breakdown.pickOrder).toBeGreaterThan(edgar.breakdown.pickOrder);
  });

  it('respects player Power Level filter when hideUnderleveled is enabled', () => {
    const player: PlayerProfile = {
      tag: '#2PP',
      name: 'TestPro',
      trophies: 55000,
      fetchedAt: '2026-12-05T00:00:00Z',
      inferredPlaystyles: ['POKE'],
      roster: {
        16000061: { power: 11, trophies: 900, hasGadget: true, hasStarPower: true, hasHypercharge: true },
        16000015: { power: 7, trophies: 300, hasGadget: false, hasStarPower: false, hasHypercharge: false },
      },
    };
    const state = makeState({ minPowerLevel: 11, hideUnderleveled: true });
    const recs = recommendPicks(state, snapshot, brawlers, maps, player);
    expect(recs.map((r) => r.brawlerId)).toEqual([16000061]);
  });

  it('advises leaving #1 S-tier carry open when BLUE holds first pick', () => {
    const blueFirst = recommendBans(makeState({ firstPickTeam: 'BLUE' }), snapshot, brawlers);
    expect(blueFirst.some((b) => b.reason.includes('leaving open'))).toBe(true);

    const redFirst = recommendBans(makeState({ firstPickTeam: 'RED' }), snapshot, brawlers);
    expect(redFirst[0]!.reason).toContain('Denies S-tier enemy 1st Pick');
  });
});

describe('DraftEngine — Comp Vulnerability Alerts', () => {
  function makeBrawler(
    id: number,
    overrides: Partial<BrawlerStaticMeta> = {}
  ): BrawlerStaticMeta {
    return {
      id,
      name: `Brawler ${id}`,
      archetypes: ['DAMAGE_DEALER'],
      preferredLane: 'FLEX',
      playstyles: [],
      skillFloor: 2,
      hasWallbreak: false,
      hasAntiAggro: false,
      hasBushScout: false,
      blindPickSafety: 0.5,
      ...overrides,
    };
  }

  function makeMap(id: number, wallDensity: 1 | 2 | 3 | 4 | 5): MapStaticMeta {
    return {
      id,
      name: `Map ${id}`,
      mode: 'gemGrab',
      activeInRanked: true,
      traits: { openness: 3, bushDensity: 2, wallDensity, waterPresence: 1 },
    };
  }

  const mapRecord = {
    1: makeMap(1, 2),
    2: makeMap(2, 4),
  };
  const brawlerRecord = {
    10: makeBrawler(10, { hasAntiAggro: true, hasWallbreak: true }),
    11: makeBrawler(11),
    12: makeBrawler(12, { hasAntiAggro: true }),
    13: makeBrawler(13, { hasWallbreak: true }),
  };

  it('does not alert before two blue picks are locked', () => {
    const state = makeState({ mapId: 2, bluePicks: [11] });
    expect(getCompVulnerabilities(state, brawlerRecord, mapRecord)).toEqual([]);
  });

  it('warns when the blue comp has no anti-aggro answer', () => {
    const state = makeState({ mapId: 1, bluePicks: [11, 13] });
    const alerts = getCompVulnerabilities(state, brawlerRecord, mapRecord);
    expect(alerts.map((alert) => alert.id)).toContain('NO_ANTI_AGGRO');
    expect(alerts.map((alert) => alert.id)).not.toContain('NO_WALLBREAK');
  });

  it('does not warn about anti-aggro when a pick provides it', () => {
    const state = makeState({ mapId: 1, bluePicks: [10, 12] });
    const alerts = getCompVulnerabilities(state, brawlerRecord, mapRecord);
    expect(alerts.map((alert) => alert.id)).not.toContain('NO_ANTI_AGGRO');
  });

  it('warns about missing wallbreak on a high-wall map', () => {
    const state = makeState({ mapId: 2, bluePicks: [11, 12] });
    const alerts = getCompVulnerabilities(state, brawlerRecord, mapRecord);
    expect(alerts.map((alert) => alert.id)).toContain('NO_WALLBREAK');
  });

  it('does not warn about wallbreak when a pick provides it', () => {
    const state = makeState({ mapId: 2, bluePicks: [11, 13] });
    const alerts = getCompVulnerabilities(state, brawlerRecord, mapRecord);
    expect(alerts.map((alert) => alert.id)).not.toContain('NO_WALLBREAK');
  });
});
