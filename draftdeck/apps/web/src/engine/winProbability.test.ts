import { describe, expect, it } from 'vitest';
import type {
  BrawlerMapStat,
  DraftState,
  MetaSnapshot,
  ModelWeightsJSON,
} from '../types/draft';
import { computeWinProbability, isModelWeightsJSON } from './winProbability';

const MAP_ID = 90000001;

function makeStat(brawlerId: number, winRate: number, games = 1000): BrawlerMapStat {
  return { brawlerId, winRate, pickRate: 0.1, games };
}

function makeSnapshot(overrides: Partial<MetaSnapshot> = {}): MetaSnapshot {
  return {
    schemaVersion: 1,
    generatedAt: '2026-12-06T00:00:00Z',
    patchDate: '2026-12-01',
    totalMatchesAnalyzed: 1000,
    mapMeta: {
      [String(MAP_ID)]: {
        HIGH: [
          makeStat(1, 0.6),
          makeStat(2, 0.5),
          makeStat(3, 0.45),
          makeStat(4, 0.5),
        ],
        MID: [],
        LOW: [],
      },
    },
    counters: {
      '1:4': { delta: 0.08, games: 100 },
      '4:1': { delta: -0.08, games: 100 },
    },
    synergies: {
      '1:2': { delta: 0.05, games: 100 },
    },
    ...overrides,
  };
}

function makeState(overrides: Partial<DraftState> = {}): DraftState {
  return {
    mapId: MAP_ID,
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

function makeWeights(overrides: Partial<ModelWeightsJSON> = {}): ModelWeightsJSON {
  return {
    schemaVersion: 1,
    trainedAt: '2026-12-06T00:00:00Z',
    embeddingDim: 0,
    bias: 0,
    brawlerBias: { '1': 0.5, '2': 0, '3': -0.5, '4': 0 },
    mapBrawlerWeight: { [String(MAP_ID)]: { '1': 0.3 } },
    synergyEmbeddings: {},
    counterAttackEmbeddings: {},
    counterDefenseEmbeddings: {},
    ...overrides,
  };
}

describe('isModelWeightsJSON', () => {
  it('accepts valid Stage 2 weights', () => {
    expect(isModelWeightsJSON(makeWeights())).toBe(true);
  });

  it('rejects absent, empty, and malformed artifacts', () => {
    expect(isModelWeightsJSON(null)).toBe(false);
    expect(isModelWeightsJSON(undefined)).toBe(false);
    expect(isModelWeightsJSON({})).toBe(false);
    expect(isModelWeightsJSON({ ...makeWeights(), schemaVersion: 2 })).toBe(false);
    expect(
      isModelWeightsJSON(makeWeights({ brawlerBias: {}, mapBrawlerWeight: {} }))
    ).toBe(false);
    expect(
      isModelWeightsJSON(
        makeWeights({ mapBrawlerWeight: { [String(MAP_ID)]: { '1': Number.NaN } } })
      )
    ).toBe(false);
  });
});

describe('computeWinProbability — Stage 2 model', () => {
  it('starts at 50/50 with no picks', () => {
    const result = computeWinProbability(makeState(), makeSnapshot(), makeWeights());
    expect(result).toEqual({ blue: 50, red: 50, source: 'MODEL' });
  });

  it('is 50/50 for evenly rated picks', () => {
    const result = computeWinProbability(
      makeState({ bluePicks: [2], redPicks: [4] }),
      makeSnapshot(),
      makeWeights()
    );
    expect(result.blue).toBe(50);
    expect(result.red).toBe(50);
  });

  it('favors the team with the stronger brawler', () => {
    const result = computeWinProbability(
      makeState({ bluePicks: [1], redPicks: [2] }),
      makeSnapshot(),
      makeWeights()
    );
    expect(result.blue).toBeGreaterThan(50);
    expect(result.red).toBe(100 - result.blue);
  });

  it('penalizes a weaker blue pick', () => {
    const result = computeWinProbability(
      makeState({ bluePicks: [3], redPicks: [2] }),
      makeSnapshot(),
      makeWeights()
    );
    expect(result.blue).toBeLessThan(50);
  });

  it('applies map-specific brawler offsets', () => {
    const withoutMapOffset = makeWeights({
      mapBrawlerWeight: { [String(MAP_ID)]: { '1': 0 } },
    });
    const withMapOffset = makeWeights();

    const base = computeWinProbability(
      makeState({ bluePicks: [1], redPicks: [2] }),
      makeSnapshot(),
      withoutMapOffset
    );
    const boosted = computeWinProbability(
      makeState({ bluePicks: [1], redPicks: [2] }),
      makeSnapshot(),
      withMapOffset
    );

    expect(boosted.blue).toBeGreaterThan(base.blue);
  });

  it('clamps extreme outputs to the 4–96% band', () => {
    const result = computeWinProbability(
      makeState({ bluePicks: [1], redPicks: [2] }),
      makeSnapshot(),
      makeWeights({ brawlerBias: { '1': 50, '2': -50, '3': 0, '4': 0 } })
    );
    expect(result.blue).toBeLessThanOrEqual(96);
    expect(result.blue).toBeGreaterThanOrEqual(4);
  });
});

describe('computeWinProbability — heuristic fallback', () => {
  it('uses map/rank win rates when weights are absent', () => {
    const result = computeWinProbability(
      makeState({ bluePicks: [1], redPicks: [2] }),
      makeSnapshot(),
      null
    );
    expect(result.source).toBe('HEURISTIC');
    expect(result.blue).toBeGreaterThan(50);
  });

  it('falls back when weights are empty or invalid', () => {
    const empty = makeWeights({ brawlerBias: {}, mapBrawlerWeight: {} });
    expect(
      computeWinProbability(makeState({ bluePicks: [1], redPicks: [2] }), makeSnapshot(), empty)
        .source
    ).toBe('HEURISTIC');
    expect(
      computeWinProbability(
        makeState({ bluePicks: [1], redPicks: [2] }),
        makeSnapshot(),
        { ...makeWeights(), bias: Number.NaN }
      ).source
    ).toBe('HEURISTIC');
  });

  it('adds empirical counter deltas', () => {
    const withCounters = computeWinProbability(
      makeState({ bluePicks: [1], redPicks: [4] }),
      makeSnapshot(),
      null
    );
    const withoutCounters = computeWinProbability(
      makeState({ bluePicks: [1], redPicks: [4] }),
      makeSnapshot({ counters: {} }),
      null
    );

    expect(withCounters.blue).toBeGreaterThan(withoutCounters.blue);
  });

  it('adds within-team synergy deltas', () => {
    const withSynergy = computeWinProbability(
      makeState({ bluePicks: [1, 2], redPicks: [3, 4] }),
      makeSnapshot(),
      null
    );
    const withoutSynergy = computeWinProbability(
      makeState({ bluePicks: [1, 2], redPicks: [3, 4] }),
      makeSnapshot({ synergies: {} }),
      null
    );

    expect(withSynergy.blue).toBeGreaterThan(withoutSynergy.blue);
  });

  it('is deterministic for the same input', () => {
    const state = makeState({ bluePicks: [1, 2], redPicks: [3, 4] });
    const snapshot = makeSnapshot();

    expect(computeWinProbability(state, snapshot, null)).toEqual(
      computeWinProbability(state, snapshot, null)
    );
  });
});
