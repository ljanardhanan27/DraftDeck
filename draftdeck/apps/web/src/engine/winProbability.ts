import type { DraftState, MetaSnapshot, ModelWeightsJSON } from '../types/draft';

export type WinProbabilitySource = 'MODEL' | 'HEURISTIC';

export interface WinProbabilityResult {
  /** Blue-side win probability, rounded to an integer percentage. */
  blue: number;
  /** Red-side win probability (always 100 - blue). */
  red: number;
  /** Whether Stage 2 weights or the calibrated heuristic produced the estimate. */
  source: WinProbabilitySource;
}

const MIN_LOGIT = -3.5;
const MAX_LOGIT = 3.5;
const MIN_PROB = 4;
const MAX_PROB = 96;

const HEURISTIC_META_SCALE = 0.8;
const HEURISTIC_COUNTER_SCALE = 1.5;
const HEURISTIC_SYNERGY_SCALE = 1.5;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNumberRecord(value: unknown): value is Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.values(value).every(isFiniteNumber);
}

/**
 * Validates the Stage 2 artifact. An absent, empty, or malformed file must trigger the
 * heuristic fallback instead of producing NaN or a silently misleading bar.
 */
export function isModelWeightsJSON(value: unknown): value is ModelWeightsJSON {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;

  const candidate = value as Record<string, unknown>;
  if (candidate.schemaVersion !== 1 || !isFiniteNumber(candidate.bias)) return false;

  const brawlerBias = candidate.brawlerBias;
  const mapBrawlerWeight = candidate.mapBrawlerWeight;

  if (!isNumberRecord(brawlerBias)) return false;

  let hasMapWeights = false;
  if (mapBrawlerWeight !== undefined && mapBrawlerWeight !== null) {
    if (typeof mapBrawlerWeight !== 'object' || Array.isArray(mapBrawlerWeight)) return false;

    const maps = Object.values(mapBrawlerWeight as Record<string, unknown>);
    // Any malformed map table invalidates the artifact so callers fall back cleanly.
    if (!maps.every(isNumberRecord)) return false;

    hasMapWeights = maps.some((entry) => Object.keys(entry).length > 0);
  }

  return Object.keys(brawlerBias).length > 0 || hasMapWeights;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, value));
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

/** Log-odds of a win rate, clamped so extreme small-sample rates cannot explode. */
function winRateToLogit(winRate: number): number {
  const p = clamp(winRate, 0.25, 0.75);
  return Math.log(p / (1 - p));
}

/**
 * Early picks carry little information. Matched picks increase confidence; a single
 * unmatched pick still nudges the bar, but only by half weight.
 */
function pickConfidence(blueCount: number, redCount: number): number {
  const matched = Math.min(blueCount, redCount, 3);
  return 0.5 + 0.5 * (matched / 3);
}

function finalize(z: number, source: WinProbabilitySource): WinProbabilityResult {
  const probability = sigmoid(clamp(z, MIN_LOGIT, MAX_LOGIT)) * 100;
  const blue = clamp(Math.round(probability), MIN_PROB, MAX_PROB);
  return { blue, red: 100 - blue, source };
}

interface ModelPickScore {
  brawlerId: number;
  weight: number;
}

function modelPickScores(
  picks: number[],
  mapId: number,
  weights: ModelWeightsJSON
): ModelPickScore[] {
  const mapWeights = weights.mapBrawlerWeight[String(mapId)];

  return picks.map((brawlerId) => {
    const bias = weights.brawlerBias[String(brawlerId)] ?? 0;
    const mapOffset = mapWeights?.[String(brawlerId)] ?? 0;
    return {
      brawlerId,
      weight: (Number.isFinite(bias) ? bias : 0) + (Number.isFinite(mapOffset) ? mapOffset : 0),
    };
  });
}

function modelLogit(state: DraftState, weights: ModelWeightsJSON): number {
  const blue = modelPickScores(state.bluePicks, state.mapId, weights);
  const red = modelPickScores(state.redPicks, state.mapId, weights);

  const blueSum = blue.reduce((total, pick) => total + pick.weight, 0);
  const redSum = red.reduce((total, pick) => total + pick.weight, 0);

  const confidence = pickConfidence(state.bluePicks.length, state.redPicks.length);
  return (weights.bias + blueSum - redSum) * confidence;
}

function sortedPairKey(a: number, b: number): string {
  return `${Math.min(a, b)}:${Math.max(a, b)}`;
}

/**
 * Calibrated heuristic log-odds:
 * - map/rank win-rate logits for each picked brawler,
 * - empirical head-to-head counter deltas,
 * - within-team synergy deltas.
 */
function heuristicLogit(state: DraftState, snapshot: MetaSnapshot): number {
  const stats = snapshot.mapMeta[String(state.mapId)]?.[state.rankTier] ?? [];
  const statsById = new Map(stats.map((stat) => [stat.brawlerId, stat]));

  const metaLogit = (picks: number[]): number =>
    picks.reduce((total, brawlerId) => {
      const stat = statsById.get(brawlerId);
      const winRate = stat && stat.games >= 10 ? stat.winRate : 0.5;
      return total + winRateToLogit(winRate);
    }, 0);

  let counterSum = 0;
  for (const blueId of state.bluePicks) {
    for (const redId of state.redPicks) {
      const counter = snapshot.counters[`${blueId}:${redId}`];
      if (counter && counter.games >= 30) {
        counterSum += counter.delta;
      }
    }
  }

  const synergySum = (picks: number[]): number => {
    let total = 0;
    for (let i = 0; i < picks.length; i += 1) {
      for (let j = i + 1; j < picks.length; j += 1) {
        const synergy = snapshot.synergies[sortedPairKey(picks[i]!, picks[j]!)];
        if (synergy && synergy.games >= 25) {
          total += synergy.delta;
        }
      }
    }
    return total;
  };

  const metaDelta = metaLogit(state.bluePicks) - metaLogit(state.redPicks);
  const synergyDelta = synergySum(state.bluePicks) - synergySum(state.redPicks);

  const confidence = pickConfidence(state.bluePicks.length, state.redPicks.length);
  return (
    (metaDelta * HEURISTIC_META_SCALE +
      counterSum * HEURISTIC_COUNTER_SCALE +
      synergyDelta * HEURISTIC_SYNERGY_SCALE) *
    confidence
  );
}

/**
 * Computes the live blue-side win probability (0-100%) for the current draft.
 *
 * Stage 2 model weights are used whenever they are present and valid. Otherwise the
 * function falls back to map/meta win rates plus empirical counter and synergy deltas.
 * Pure and deterministic: no DOM, network, or randomness.
 */
export function computeWinProbability(
  state: DraftState,
  snapshot: MetaSnapshot,
  weights: ModelWeightsJSON | null | undefined
): WinProbabilityResult {
  if (weights && isModelWeightsJSON(weights)) {
    return finalize(modelLogit(state, weights), 'MODEL');
  }

  return finalize(heuristicLogit(state, snapshot), 'HEURISTIC');
}
