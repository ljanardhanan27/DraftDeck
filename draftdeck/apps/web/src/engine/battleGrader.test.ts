import { describe, expect, it } from 'vitest';
import type {
  BrawlerArchetype,
  BrawlerMapStat,
  BrawlerStaticMeta,
  MapStaticMeta,
  MetaSnapshot,
  NormalizedBattle,
} from '../types/draft';
import {
  buildDraftStateFromBattle,
  describeBattleInsight,
  gradeBattle,
  gradeBattles,
  gradeFromDelta,
  summarizeBattleReviews,
  type BattleReview,
  type DraftGrade,
} from './battleGrader';

const MAP_ID = 100;

const MAPS: Record<number, MapStaticMeta> = {
  [MAP_ID]: {
    id: MAP_ID,
    name: 'Test Arena',
    mode: 'knockout',
    activeInRanked: true,
    traits: { openness: 3, bushDensity: 2, wallDensity: 4, waterPresence: 1 },
  },
};

function makeBrawler(
  id: number,
  name: string,
  overrides: Partial<BrawlerStaticMeta> = {}
): BrawlerStaticMeta {
  return {
    id,
    name,
    archetypes: ['DAMAGE_DEALER'] as BrawlerArchetype[],
    preferredLane: 'FLEX',
    playstyles: ['POKE'],
    skillFloor: 2,
    hasWallbreak: false,
    hasAntiAggro: false,
    hasBushScout: false,
    blindPickSafety: 0.5,
    ...overrides,
  };
}

const BRAWLERS: Record<number, BrawlerStaticMeta> = {
  10: makeBrawler(10, 'Blue One'),
  11: makeBrawler(11, 'Blue Two'),
  12: makeBrawler(12, 'Blue Three'),
  20: makeBrawler(20, 'Enemy Thrower', {
    archetypes: ['THROWER'],
    hasWallbreak: false,
  }),
  21: makeBrawler(21, 'Enemy Assassin', { archetypes: ['ASSASSIN'] }),
  22: makeBrawler(22, 'Enemy Three'),
  30: makeBrawler(30, 'Our Thrower', { archetypes: ['THROWER'] }),
  31: makeBrawler(31, 'Our Wallbreak', { hasWallbreak: true }),
  32: makeBrawler(32, 'Our Anti-Aggro', { hasAntiAggro: true }),
};

function makeStats(
  ids: number[],
  winRate: number,
  pickRate = 0.2
): BrawlerMapStat[] {
  return ids.map((brawlerId) => ({ brawlerId, winRate, pickRate, games: 120 }));
}

function makeSnapshot(blueIds: number[], redIds: number[], blueWR: number, redWR: number): MetaSnapshot {
  const stats = [...makeStats(blueIds, blueWR), ...makeStats(redIds, redWR)];

  return {
    schemaVersion: 1,
    generatedAt: '2026-12-06T00:00:00.000Z',
    patchDate: '2026-12-01',
    totalMatchesAnalyzed: 1000,
    mapMeta: {
      [String(MAP_ID)]: { LOW: stats, MID: stats, HIGH: stats },
    },
    counters: {},
    synergies: {},
  };
}

function makeBattle(
  bluePicks: number[],
  redPicks: number[],
  overrides: Partial<NormalizedBattle> = {}
): NormalizedBattle {
  const bluePlayers = bluePicks.map((brawlerId, index) => ({
    tag: `#BLUE${index}`,
    name: `Blue ${index}`,
    brawlerId,
    power: 11,
    trophies: 1000,
  }));
  const redPlayers = redPicks.map((brawlerId, index) => ({
    tag: `#RED${index}`,
    name: `Red ${index}`,
    brawlerId,
    power: 11,
    trophies: 1000,
  }));

  return {
    matchKey: `match-${bluePicks.join('-')}-${redPicks.join('-')}`,
    battleTime: '2026-12-06T12:00:00.000Z',
    mapId: MAP_ID,
    mode: 'knockout',
    rankTier: 'HIGH',
    result: 'victory',
    playerBrawlerId: bluePicks[0]!,
    bluePicks,
    redPicks,
    bluePlayers,
    redPlayers,
    ...overrides,
  };
}

const NEGATIVE_SNAPSHOT = makeSnapshot([10, 11, 12], [20, 21, 22], 0.35, 0.65);

describe('buildDraftStateFromBattle', () => {
  it('reconstructs a Ranked 1-2-2-1 state with no bans', () => {
    const state = buildDraftStateFromBattle(makeBattle([10, 11, 12], [20, 21, 22]));

    expect(state).toEqual({
      mapId: MAP_ID,
      format: 'RANKED_1221',
      firstPickTeam: 'BLUE',
      rankTier: 'HIGH',
      preferredPlaystyles: [],
      minPowerLevel: 11,
      hideUnderleveled: false,
      blueBans: [],
      redBans: [],
      bluePicks: [10, 11, 12],
      redPicks: [20, 21, 22],
      globalBans: [],
    });
  });

  it('copies pick arrays instead of sharing references', () => {
    const battle = makeBattle([10, 11, 12], [20, 21, 22]);
    const state = buildDraftStateFromBattle(battle);

    state.bluePicks.push(99);
    expect(battle.bluePicks).toEqual([10, 11, 12]);
  });
});

describe('gradeFromDelta', () => {
  it.each<[number, DraftGrade]>([
    [20, 'S'],
    [8, 'S'],
    [7, 'A'],
    [3, 'A'],
    [2, 'B'],
    [0, 'B'],
    [-2, 'B'],
    [-3, 'C'],
    [-7, 'C'],
    [-8, 'D'],
    [-20, 'D'],
  ])('maps delta %i to grade %s', (delta, grade) => {
    expect(gradeFromDelta(delta)).toBe(grade);
  });
});

describe('gradeBattle', () => {
  it('grades a favourable draft as S/A with a positive delta', () => {
    const battle = makeBattle([10, 11, 12], [20, 21, 22]);
    const snapshot = makeSnapshot([10, 11, 12], [20, 21, 22], 0.65, 0.35);

    const review = gradeBattle(battle, snapshot, null, BRAWLERS, MAPS);

    expect(review).not.toBeNull();
    expect(['S', 'A']).toContain(review!.grade);
    expect(review!.delta).toBeGreaterThan(0);
    expect(review!.winProbability.blue + review!.winProbability.red).toBe(100);
    expect(review!.insight).toMatch(/^Draft edge \(\+\d+%\):/);
    expect(review!.insight.endsWith('.')).toBe(true);
  });

  it('detects uncountered enemy throwers in a losing draft', () => {
    const battle = makeBattle([10, 11, 12], [20, 21, 22]);

    const review = gradeBattle(battle, NEGATIVE_SNAPSHOT, null, BRAWLERS, MAPS);

    expect(review).not.toBeNull();
    expect(['C', 'D']).toContain(review!.grade);
    expect(review!.delta).toBeLessThan(0);
    expect(review!.insight).toMatch(
      /^Outdrafted \(-?\d+%\): enemy throwers went uncountered\.$/
    );
  });

  it('falls back to assassin pressure when no thrower is present', () => {
    const battle = makeBattle([10, 11, 12], [21, 22, 23]);
    const snapshot = makeSnapshot([10, 11, 12], [21, 22, 23], 0.35, 0.65);

    const review = gradeBattle(battle, snapshot, null, BRAWLERS, MAPS);

    expect(review!.insight).toMatch(/no answer to their assassin pressure/);
  });

  it('rewards a thrower pick when the enemy has no wallbreak', () => {
    const battle = makeBattle([30, 11, 12], [20, 21, 22]);
    const snapshot = makeSnapshot([30, 11, 12], [20, 21, 22], 0.65, 0.35);

    const review = gradeBattle(battle, snapshot, null, BRAWLERS, MAPS);

    expect(review!.insight).toMatch(/your throwers were left uncontested/);
  });

  it('returns an even-draft insight at a 50/50 evaluation', () => {
    const battle = makeBattle([10, 11, 12], [20, 21, 22]);
    const snapshot = makeSnapshot([10, 11, 12], [20, 21, 22], 0.5, 0.5);

    const review = gradeBattle(battle, snapshot, null, BRAWLERS, MAPS);

    expect(review!.delta).toBe(0);
    expect(review!.grade).toBe('B');
    expect(review!.insight).toBe(
      'Even draft (0%): the matchup came down to execution.'
    );
  });

  it('flags a good draft that lost and a bad draft that won', () => {
    const goodSnapshot = makeSnapshot([10, 11, 12], [20, 21, 22], 0.65, 0.35);
    const goodLoss = gradeBattle(
      makeBattle([10, 11, 12], [20, 21, 22], { result: 'defeat' }),
      goodSnapshot,
      null,
      BRAWLERS,
      MAPS
    );

    const badWin = gradeBattle(
      makeBattle([10, 11, 12], [20, 21, 22], { result: 'victory' }),
      NEGATIVE_SNAPSHOT,
      null,
      BRAWLERS,
      MAPS
    );

    expect(goodLoss!.resultMismatch).toBe(true);
    expect(badWin!.resultMismatch).toBe(true);
  });

  it('returns null for a map that is not in the static catalog', () => {
    const review = gradeBattle(
      makeBattle([10, 11, 12], [20, 21, 22], { mapId: 999 }),
      NEGATIVE_SNAPSHOT,
      null,
      BRAWLERS,
      MAPS
    );

    expect(review).toBeNull();
  });

  it('is deterministic for identical inputs', () => {
    const battle = makeBattle([10, 11, 12], [20, 21, 22]);

    expect(gradeBattle(battle, NEGATIVE_SNAPSHOT, null, BRAWLERS, MAPS)).toEqual(
      gradeBattle(battle, NEGATIVE_SNAPSHOT, null, BRAWLERS, MAPS)
    );
  });
});

describe('gradeBattles', () => {
  it('sorts newest first, skips unknown maps, and respects the limit', () => {
    const snapshot = makeSnapshot([10, 11, 12], [20, 21, 22], 0.5, 0.5);
    const battles = [
      makeBattle([10, 11, 12], [20, 21, 22], {
        matchKey: 'old',
        battleTime: '2026-12-01T00:00:00.000Z',
      }),
      makeBattle([10, 11, 12], [20, 21, 22], {
        matchKey: 'new',
        battleTime: '2026-12-03T00:00:00.000Z',
      }),
      makeBattle([10, 11, 12], [20, 21, 22], {
        matchKey: 'unsupported',
        battleTime: '2026-12-04T00:00:00.000Z',
        mapId: 999,
      }),
      makeBattle([10, 11, 12], [20, 21, 22], {
        matchKey: 'middle',
        battleTime: '2026-12-02T00:00:00.000Z',
      }),
    ];

    const reviews = gradeBattles(battles, snapshot, null, BRAWLERS, MAPS, 2);

    expect(reviews.map((review) => review.matchKey)).toEqual(['new', 'middle']);
  });
});

describe('describeBattleInsight', () => {
  it('always returns exactly one sentence for a positive edge', () => {
    const insight = describeBattleInsight(
      makeBattle([10, 11, 12], [20, 21, 22]),
      12,
      BRAWLERS
    );

    expect(insight.match(/\./g)).toHaveLength(1);
    expect(insight).toBe(
      'Draft edge (+12%): your comp outvalued theirs on this map.'
    );
  });
});

describe('summarizeBattleReviews', () => {
  function review(grade: DraftGrade, delta: number, result: NormalizedBattle['result']): BattleReview {
    return {
      matchKey: `${grade}-${result}-${delta}`,
      battleTime: null,
      mapId: MAP_ID,
      mapName: 'Test Arena',
      mode: 'knockout',
      result,
      grade,
      delta,
      winProbability: { blue: 50 + delta, red: 50 - delta, source: 'HEURISTIC' },
      insight: 'test',
      resultMismatch: false,
      playerBrawlerId: 10,
      bluePicks: [10, 11, 12],
      redPicks: [20, 21, 22],
    };
  }

  it('returns a zeroed summary for no reviews', () => {
    expect(summarizeBattleReviews([])).toEqual({
      games: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      averageGrade: null,
      averageGradePoints: 0,
      averageDelta: 0,
    });
  });

  it('counts results and averages grade points and delta', () => {
    const summary = summarizeBattleReviews([
      review('S', 12, 'victory'),
      review('C', -5, 'defeat'),
      review('B', 1, 'draw'),
    ]);

    expect(summary).toEqual({
      games: 3,
      wins: 1,
      losses: 1,
      draws: 1,
      averageGrade: 'B',
      averageGradePoints: 3.3,
      averageDelta: 3,
    });
  });
});
