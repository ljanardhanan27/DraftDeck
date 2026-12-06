import type {
  BrawlerStaticMeta,
  MapStaticMeta,
  MetaSnapshot,
  ModelWeightsJSON,
  NormalizedBattle,
  DraftState,
} from '../types/draft';
import {
  computeWinProbability,
  type WinProbabilityResult,
} from './winProbability';

export type DraftGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export interface BattleReview {
  matchKey: string;
  battleTime: string | null;
  mapId: number;
  mapName: string;
  mode: string;
  result: NormalizedBattle['result'];
  grade: DraftGrade;
  /** Blue-side draft advantage at the end of the draft (percentage points from 50). */
  delta: number;
  winProbability: WinProbabilityResult;
  /** Single-sentence explanation of the draft edge or deficit. */
  insight: string;
  /** True when the draft grade and the actual result disagree (e.g. A-grade loss). */
  resultMismatch: boolean;
  playerBrawlerId: number;
  bluePicks: number[];
  redPicks: number[];
}

export interface BattleReviewSummary {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  averageGrade: DraftGrade | null;
  averageGradePoints: number;
  averageDelta: number;
}

export const GRADE_POINTS: Record<DraftGrade, number> = {
  S: 5,
  A: 4,
  B: 3,
  C: 2,
  D: 1,
};

/** Draft Grade boundaries. Delta is percentage points above/below 50%. */
export function gradeFromDelta(delta: number): DraftGrade {
  if (delta >= 8) return 'S';
  if (delta >= 3) return 'A';
  if (delta >= -2) return 'B';
  if (delta >= -7) return 'C';
  return 'D';
}

/** Maps a 1-5 average back to the closest letter grade. */
export function gradeFromPoints(points: number): DraftGrade {
  if (points >= 4.5) return 'S';
  if (points >= 3.5) return 'A';
  if (points >= 2.5) return 'B';
  if (points >= 1.5) return 'C';
  return 'D';
}

/**
 * Reconstructs the final draft state for a historical match. Bans are unavailable in
 * the public battlelog, so the review intentionally grades picks only.
 */
export function buildDraftStateFromBattle(battle: NormalizedBattle): DraftState {
  return {
    mapId: battle.mapId,
    format: 'RANKED_1221',
    firstPickTeam: 'BLUE',
    rankTier: battle.rankTier,
    preferredPlaystyles: [],
    minPowerLevel: 11,
    hideUnderleveled: false,
    blueBans: [],
    redBans: [],
    bluePicks: [...battle.bluePicks],
    redPicks: [...battle.redPicks],
    globalBans: [],
  };
}

function signedPercent(delta: number): string {
  return `${delta > 0 ? '+' : ''}${delta}%`;
}

function resolveBrawlers(
  ids: number[],
  brawlers: Record<number, BrawlerStaticMeta>
): BrawlerStaticMeta[] {
  return ids
    .map((id) => brawlers[id])
    .filter((brawler): brawler is BrawlerStaticMeta => Boolean(brawler));
}

function hasArchetype(
  brawler: BrawlerStaticMeta,
  archetype: BrawlerStaticMeta['archetypes'][number]
): boolean {
  return brawler.archetypes.includes(archetype);
}

/**
 * Builds one deterministic sentence that explains the biggest draft signal.
 * Priority: uncountered archetypes -> generic map value -> even matchup.
 */
export function describeBattleInsight(
  battle: NormalizedBattle,
  delta: number,
  brawlers: Record<number, BrawlerStaticMeta>
): string {
  const blue = resolveBrawlers(battle.bluePicks, brawlers);
  const red = resolveBrawlers(battle.redPicks, brawlers);

  if (delta <= -3) {
    const enemyThrowers = red.filter((brawler) => hasArchetype(brawler, 'THROWER'));
    const blueHasWallbreak = blue.some((brawler) => brawler.hasWallbreak);

    if (enemyThrowers.length > 0 && !blueHasWallbreak) {
      return `Outdrafted (${signedPercent(delta)}): enemy throwers went uncountered.`;
    }

    const enemyAggro = red.filter(
      (brawler) =>
        hasArchetype(brawler, 'ASSASSIN') || hasArchetype(brawler, 'TANK')
    );
    const blueHasAntiAggro = blue.some((brawler) => brawler.hasAntiAggro);

    if (enemyAggro.length > 0 && !blueHasAntiAggro) {
      return `Outdrafted (${signedPercent(delta)}): no answer to their assassin pressure.`;
    }

    return `Outdrafted (${signedPercent(delta)}): their comp held the stronger map matchup.`;
  }

  if (delta >= 3) {
    const blueThrowers = blue.filter((brawler) => hasArchetype(brawler, 'THROWER'));
    const redHasWallbreak = red.some((brawler) => brawler.hasWallbreak);

    if (blueThrowers.length > 0 && !redHasWallbreak) {
      return `Draft edge (${signedPercent(delta)}): your throwers were left uncontested.`;
    }

    return `Draft edge (${signedPercent(delta)}): your comp outvalued theirs on this map.`;
  }

  return `Even draft (${signedPercent(delta)}): the matchup came down to execution.`;
}

function isResultMismatch(grade: DraftGrade, result: NormalizedBattle['result']): boolean {
  if ((grade === 'S' || grade === 'A') && result === 'defeat') return true;
  if ((grade === 'C' || grade === 'D') && result === 'victory') return true;
  return false;
}

/**
 * Grades one historical Ranked match. Returns null when the map is unknown so the
 * review list never shows a meaningless 50/50 placeholder.
 */
export function gradeBattle(
  battle: NormalizedBattle,
  snapshot: MetaSnapshot,
  weights: ModelWeightsJSON | null | undefined,
  brawlers: Record<number, BrawlerStaticMeta>,
  maps: Record<number, MapStaticMeta>
): BattleReview | null {
  const map = maps[battle.mapId];
  if (!map) return null;

  const state = buildDraftStateFromBattle(battle);
  const winProbability = computeWinProbability(state, snapshot, weights);
  const delta = winProbability.blue - 50;
  const grade = gradeFromDelta(delta);

  return {
    matchKey: battle.matchKey,
    battleTime: battle.battleTime,
    mapId: battle.mapId,
    mapName: map.name,
    mode: map.mode,
    result: battle.result,
    grade,
    delta,
    winProbability,
    insight: describeBattleInsight(battle, delta, brawlers),
    resultMismatch: isResultMismatch(grade, battle.result),
    playerBrawlerId: battle.playerBrawlerId,
    bluePicks: [...battle.bluePicks],
    redPicks: [...battle.redPicks],
  };
}

/** Grades a battlelog newest-first, skipping unknown maps and capping the list. */
export function gradeBattles(
  battles: NormalizedBattle[],
  snapshot: MetaSnapshot,
  weights: ModelWeightsJSON | null | undefined,
  brawlers: Record<number, BrawlerStaticMeta>,
  maps: Record<number, MapStaticMeta>,
  limit = 25
): BattleReview[] {
  return battles
    .map((battle) => gradeBattle(battle, snapshot, weights, brawlers, maps))
    .filter((review): review is BattleReview => Boolean(review))
    .sort((a, b) => (b.battleTime ?? '').localeCompare(a.battleTime ?? ''))
    .slice(0, Math.max(0, limit));
}

/** Aggregates a review list for the stats header cards. */
export function summarizeBattleReviews(reviews: BattleReview[]): BattleReviewSummary {
  if (reviews.length === 0) {
    return {
      games: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      averageGrade: null,
      averageGradePoints: 0,
      averageDelta: 0,
    };
  }

  const points = reviews.reduce((sum, review) => sum + GRADE_POINTS[review.grade], 0);
  const delta = reviews.reduce((sum, review) => sum + review.delta, 0);
  const averageGradePoints = points / reviews.length;

  return {
    games: reviews.length,
    wins: reviews.filter((review) => review.result === 'victory').length,
    losses: reviews.filter((review) => review.result === 'defeat').length,
    draws: reviews.filter((review) => review.result === 'draw').length,
    averageGrade: gradeFromPoints(averageGradePoints),
    averageGradePoints: Math.round(averageGradePoints * 10) / 10,
    averageDelta: Math.round(delta / reviews.length),
  };
}
