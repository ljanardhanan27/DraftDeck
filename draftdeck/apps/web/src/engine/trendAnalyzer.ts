import type {
  BrawlerTrend,
  MetaSnapshot,
  RankTier,
  ReasonTag,
} from '../types/draft';

/** Trend classification tags for UI badges */
export type TrendTag =
  | 'RISING_WR'
  | 'RISING_PR'
  | 'FALLING_WR'
  | 'FALLING_PR'
  | 'META_DEFINING'
  | 'STABLE';

export interface TrendSignal {
  brawlerId: number;
  trend: TrendTag;
  magnitude: number;    // 0-1 confidence
  deltaWR: number;
  deltaPR: number;
}

/** Thresholds for trend classification */
const THRESHOLDS = {
  RISING_WR: 0.03,
  RISING_PR: 0.05,
  FALLING_WR: -0.03,
  FALLING_PR: -0.05,
  META_DEFINING_WR: 0.55,
  META_DEFINING_PR: 0.20,
  MIN_RECENT_GAMES: 50,
} as const;

/**
 * Classify a brawler's trend based on deltaWR, deltaPR, and recent performance.
 */
function classifyTrend(trend: BrawlerTrend): TrendTag {
  const { deltaWR, deltaPR, recentWR, recentPR, recentGames } = trend;

  // Meta-defining: high win rate AND high pick rate currently
  if (recentGames >= THRESHOLDS.MIN_RECENT_GAMES &&
      recentWR >= THRESHOLDS.META_DEFINING_WR &&
      recentPR >= THRESHOLDS.META_DEFINING_PR) {
    return 'META_DEFINING';
  }

  // Rising win rate
  if (deltaWR >= THRESHOLDS.RISING_WR && recentGames >= THRESHOLDS.MIN_RECENT_GAMES) {
    return 'RISING_WR';
  }

  // Rising pick rate
  if (deltaPR >= THRESHOLDS.RISING_PR && recentGames >= THRESHOLDS.MIN_RECENT_GAMES) {
    return 'RISING_PR';
  }

  // Falling win rate
  if (deltaWR <= THRESHOLDS.FALLING_WR && recentGames >= THRESHOLDS.MIN_RECENT_GAMES) {
    return 'FALLING_WR';
  }

  // Falling pick rate
  if (deltaPR <= THRESHOLDS.FALLING_PR && recentGames >= THRESHOLDS.MIN_RECENT_GAMES) {
    return 'FALLING_PR';
  }

  return 'STABLE';
}

/**
 * Compute trend magnitude (0-1 confidence) based on sample sizes and delta magnitude.
 */
function computeMagnitude(trend: BrawlerTrend, tag: TrendTag): number {
  const { deltaWR, deltaPR, recentGames, baselineGames } = trend;

  // Base confidence from sample sizes
  const sampleConfidence = Math.min(
    (recentGames + baselineGames) / 200, // Max confidence at 200 total games
    1
  );

  // Delta magnitude factor
  let deltaFactor = 0;
  if (tag === 'RISING_WR' || tag === 'FALLING_WR') {
    deltaFactor = Math.min(Math.abs(deltaWR) / 0.1, 1); // Max at 10% WR delta
  } else if (tag === 'RISING_PR' || tag === 'FALLING_PR') {
    deltaFactor = Math.min(Math.abs(deltaPR) / 0.15, 1); // Max at 15% PR delta
  } else if (tag === 'META_DEFINING') {
    deltaFactor = 0.8; // High confidence for meta-defining
  } else {
    deltaFactor = 0.3;
  }

  return Math.min(sampleConfidence * 0.5 + deltaFactor * 0.5, 1);
}

/**
 * Get a ReasonTag for a trend signal to display in recommendation reasons.
 */
export function getTrendReasonTag(signal: TrendSignal): ReasonTag {
  const labels: Record<TrendTag, { label: string; impact: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' }> = {
    RISING_WR: { label: '📈 Rising Win Rate', impact: 'POSITIVE' },
    RISING_PR: { label: '📈 Rising Pick Rate', impact: 'POSITIVE' },
    FALLING_WR: { label: '📉 Falling Win Rate', impact: 'NEGATIVE' },
    FALLING_PR: { label: '📉 Falling Pick Rate', impact: 'NEGATIVE' },
    META_DEFINING: { label: '🔥 Meta Defining', impact: 'POSITIVE' },
    STABLE: { label: 'Stable Meta', impact: 'NEUTRAL' },
  };

  const { label, impact } = labels[signal.trend];
  return {
    label,
    impact,
    delta: signal.trend === 'FALLING_WR' || signal.trend === 'FALLING_PR'
      ? -signal.magnitude * 0.05
      : signal.magnitude * 0.05,
  };
}

/**
 * Compute trend signals for the current map and rank tier.
 * Returns array of TrendSignal sorted by magnitude (strongest first).
 */
export function computeTrendSignals(
  snapshot: MetaSnapshot,
  mapId: number,
  rankTier: RankTier
): TrendSignal[] {
  const mapTrends = snapshot.trends?.[String(mapId)]?.[rankTier];
  if (!mapTrends) return [];

  const signals: TrendSignal[] = [];

  for (const [brawlerIdStr, trend] of Object.entries(mapTrends)) {
    const brawlerId = Number(brawlerIdStr);
    const tag = classifyTrend(trend);
    if (tag === 'STABLE') continue; // Skip stable trends

    const magnitude = computeMagnitude(trend, tag);
    signals.push({
      brawlerId,
      trend: tag,
      magnitude,
      deltaWR: trend.deltaWR,
      deltaPR: trend.deltaPR,
    });
  }

  // Sort by magnitude descending (strongest trends first)
  return signals.sort((a, b) => b.magnitude - a.magnitude);
}

/**
 * Get trend signal for a specific brawler on current map/tier.
 * Returns null if no significant trend.
 */
export function getBrawlerTrend(
  snapshot: MetaSnapshot,
  mapId: number,
  rankTier: RankTier,
  brawlerId: number
): TrendSignal | null {
  const trend = snapshot.trends?.[String(mapId)]?.[rankTier]?.[brawlerId];
  if (!trend) return null;

  const tag = classifyTrend(trend);
  if (tag === 'STABLE') return null;

  const magnitude = computeMagnitude(trend, tag);
  return {
    brawlerId,
    trend: tag,
    magnitude,
    deltaWR: trend.deltaWR,
    deltaPR: trend.deltaPR,
  };
}