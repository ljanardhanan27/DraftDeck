import { describe, expect, it } from 'vitest';
import type {
  BrawlerMapStat,
  BrawlerStaticMeta,
  MapStaticMeta,
  MetaSnapshot,
} from '../types/draft';
import {
  buildPuzzleShareText,
  getDailyPuzzle,
  getPuzzleResultTier,
  getUtcDateKey,
} from './dailyPuzzle';
import { getCurrentPickContext, recommendPicks } from './scorer';

const DATE_KEY = '2026-12-06';

function makeBrawler(id: number, name: string): BrawlerStaticMeta {
  return {
    id,
    name,
    archetypes: ['DAMAGE_DEALER'],
    preferredLane: 'FLEX',
    playstyles: [],
    skillFloor: 2,
    hasWallbreak: false,
    hasAntiAggro: false,
    hasBushScout: false,
    blindPickSafety: 0.6,
  };
}

const brawlers: Record<number, BrawlerStaticMeta> = Object.fromEntries(
  Array.from({ length: 12 }, (_, index) => {
    const id = 101 + index;
    return [id, makeBrawler(id, `Brawler ${id}`)];
  })
);

const map: MapStaticMeta = {
  id: 1,
  name: 'Test Arena',
  mode: 'gemGrab',
  activeInRanked: true,
  traits: { openness: 3, bushDensity: 2, wallDensity: 3, waterPresence: 1 },
};

const maps: Record<number, MapStaticMeta> = { [map.id]: map };

function makeStat(brawlerId: number, winRate: number): BrawlerMapStat {
  return { brawlerId, winRate, pickRate: 0.2, games: 1000 };
}

const snapshot: MetaSnapshot = {
  schemaVersion: 1,
  generatedAt: '2026-12-06T00:00:00Z',
  patchDate: '2026-12-01',
  totalMatchesAnalyzed: 1000,
  mapMeta: {
    [String(map.id)]: {
      HIGH: Array.from({ length: 12 }, (_, index) =>
        makeStat(101 + index, 0.62 - index * 0.01)
      ),
      MID: [],
      LOW: [],
    },
  },
  counters: {},
  synergies: {},
};

function requirePuzzle(dateKey = DATE_KEY) {
  const puzzle = getDailyPuzzle(dateKey, snapshot, brawlers, maps);
  expect(puzzle).not.toBeNull();
  return puzzle!;
}

describe('getUtcDateKey', () => {
  it('uses the UTC calendar date', () => {
    expect(getUtcDateKey(new Date('2026-12-06T23:59:59Z'))).toBe('2026-12-06');
    expect(getUtcDateKey(new Date('2026-12-07T00:00:00Z'))).toBe('2026-12-07');
  });
});

describe('getDailyPuzzle', () => {
  it('is deterministic for the same UTC date', () => {
    const first = getDailyPuzzle(DATE_KEY, snapshot, brawlers, maps);
    const second = getDailyPuzzle(DATE_KEY, snapshot, brawlers, maps);

    expect(first).toEqual(second);
  });

  it('creates a slot 6 Blue last-pick scenario with five locked picks', () => {
    const puzzle = requirePuzzle();
    const context = getCurrentPickContext(puzzle.state);
    const picks = [...puzzle.bluePicks, ...puzzle.redPicks];

    expect(context.slot).toBe(6);
    expect(context.activeTeam).toBe('BLUE');
    expect(puzzle.bluePicks).toHaveLength(2);
    expect(puzzle.redPicks).toHaveLength(3);
    expect(picks).toHaveLength(5);
    expect(new Set(picks.map((pick) => pick.brawlerId)).size).toBe(5);
  });

  it('reveals the engine #1 recommendation as the answer', () => {
    const puzzle = requirePuzzle();
    const recommendations = recommendPicks(puzzle.state, snapshot, brawlers, maps);

    expect(recommendations.length).toBeGreaterThan(0);
    expect(puzzle.answer.brawlerId).toBe(recommendations[0]!.brawlerId);
    expect(puzzle.answer.explanation.length).toBeGreaterThan(0);
    expect(puzzle.topChoices).toHaveLength(3);
  });

  it('never answers with a brawler that is already picked', () => {
    const puzzle = requirePuzzle();
    const picked = [...puzzle.state.bluePicks, ...puzzle.state.redPicks];

    expect(picked).not.toContain(puzzle.answer.brawlerId);
  });

  it('advances the puzzle number per date', () => {
    const first = requirePuzzle('2026-12-06');
    const second = requirePuzzle('2026-12-07');

    expect(second.puzzleNumber).toBe(first.puzzleNumber + 1);
  });

  it('returns null for invalid dates', () => {
    expect(getDailyPuzzle('2026-02-30', snapshot, brawlers, maps)).toBeNull();
    expect(getDailyPuzzle('not-a-date', snapshot, brawlers, maps)).toBeNull();
  });
});

describe('puzzle result grading and scorecard', () => {
  it('grades exact, top-3, and miss guesses', () => {
    const puzzle = requirePuzzle();
    const runnerUp = puzzle.topChoices[1]!;
    const pickedOrTop = new Set([
      ...puzzle.state.bluePicks,
      ...puzzle.state.redPicks,
      ...puzzle.topChoices.map((choice) => choice.brawlerId),
    ]);
    const miss = Object.keys(brawlers)
      .map(Number)
      .find((id) => !pickedOrTop.has(id))!;

    expect(getPuzzleResultTier(puzzle, puzzle.answer.brawlerId)).toBe('EXACT');
    expect(getPuzzleResultTier(puzzle, runnerUp.brawlerId)).toBe('TOP3');
    expect(getPuzzleResultTier(puzzle, miss)).toBe('MISS');
  });

  it('builds a Wordle-style scorecard for an exact pick', () => {
    const puzzle = requirePuzzle();
    const text = buildPuzzleShareText(
      puzzle,
      { brawlerId: puzzle.answer.brawlerId, name: puzzle.answer.name },
      'https://example.test/puzzle'
    );

    expect(text).toContain(`DraftDeck Daily #${puzzle.puzzleNumber}`);
    expect(text).toContain(puzzle.mapName);
    expect(text).toContain('🟩');
    expect(text).toContain(puzzle.answer.name);
    expect(text).toContain('https://example.test/puzzle');
  });

  it('uses the top-3 and miss emoji appropriately', () => {
    const puzzle = requirePuzzle();
    const runnerUp = puzzle.topChoices[1]!;
    const pickedOrTop = new Set([
      ...puzzle.state.bluePicks,
      ...puzzle.state.redPicks,
      ...puzzle.topChoices.map((choice) => choice.brawlerId),
    ]);
    const miss = Object.keys(brawlers)
      .map(Number)
      .find((id) => !pickedOrTop.has(id))!;

    const top3Text = buildPuzzleShareText(
      puzzle,
      { brawlerId: runnerUp.brawlerId, name: runnerUp.name },
      'https://example.test/puzzle'
    );
    const missText = buildPuzzleShareText(
      puzzle,
      { brawlerId: miss, name: brawlers[miss]!.name },
      'https://example.test/puzzle'
    );

    expect(top3Text).toContain('🟨');
    expect(top3Text).toContain('🎯 Best:');
    expect(missText).toContain('🟥');
  });
});
