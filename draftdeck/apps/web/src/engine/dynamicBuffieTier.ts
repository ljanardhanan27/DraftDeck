import type { BrawlerStaticMeta, BrawlerMapStat } from '../types/draft';

/**
 * Dynamic Buffie Tier computed from live map stats.
 * Replaces static buffieTier field with data-driven calculation.
 * 
 * Formula: power = (winRate - 0.5) + pickRate * 0.3
 * - winRate centered at 0.5 (50%)
 * - pickRate weighted at 30% (popularity indicates strength)
 * 
 * Thresholds:
 * - S: power > 0.18  (e.g., 65% WR + 20% PR = 0.15 + 0.06 = 0.21)
 * - A: power > 0.08  (e.g., 58% WR + 15% PR = 0.08 + 0.045 = 0.125)
 * - B: power > 0.02  (e.g., 53% WR + 10% PR = 0.03 + 0.03 = 0.06)
 * - NONE: below 0.02
 */
export type DynamicBuffieTier = 'S' | 'A' | 'B' | 'NONE';

export function computeDynamicBuffieTier(
  brawler: BrawlerStaticMeta,
  stat: BrawlerMapStat | undefined,
  minGames = 30
): DynamicBuffieTier {
  if (!stat || stat.games < minGames) {
    // Fall back to static tier if available, else NONE
    return (brawler.buffieTier as DynamicBuffieTier) ?? 'NONE';
  }

  const power = (stat.winRate - 0.5) + stat.pickRate * 0.3;

  if (power > 0.18) return 'S';
  if (power > 0.08) return 'A';
  if (power > 0.02) return 'B';
  return 'NONE';
}

export function getDynamicBuffieScoreDelta(tier: DynamicBuffieTier): number {
  switch (tier) {
    case 'S': return 0.055;
    case 'A': return 0.025;
    case 'B': return 0.01;
    default: return 0;
  }
}

export function getDynamicBuffieReasonTag(
  tier: DynamicBuffieTier,
  isDynamic: boolean
): { label: string; impact: 'POSITIVE' | 'NEUTRAL'; delta: number } | null {
  if (tier === 'NONE') return null;

  const prefix = isDynamic ? 'Live ' : '';
  const labels: Record<Exclude<DynamicBuffieTier, 'NONE'>, string> = {
    S: `${prefix}S-Tier Meta`,
    A: `${prefix}A-Tier Strong`,
    B: `${prefix}B-Tier Viable`,
  };

  return {
    label: labels[tier],
    impact: 'POSITIVE',
    delta: getDynamicBuffieScoreDelta(tier),
  };
}