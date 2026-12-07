import type {
  BrawlerStaticMeta,
  ReasonTag,
} from '../types/draft';

/**
 * Accessor for the Buffie meta tier of a brawler.
 * Defaults to 'NONE' if not specified.
 */
export function getBuffieTier(brawler: BrawlerStaticMeta): 'S' | 'A' | 'B' | 'NONE' {
  return brawler.buffieTier ?? 'NONE';
}

/**
 * Accessor for the Heist safe DPS rating of a brawler.
 * Defaults to 2 if not specified.
 */
export function getSafeDps(brawler: BrawlerStaticMeta): 1 | 2 | 3 | 4 | 5 {
  return brawler.safeDps ?? 2;
}

/**
 * Accessor for the mobility rating of a brawler.
 * Defaults to 'NORMAL' if not specified.
 */
export function getMobility(brawler: BrawlerStaticMeta): 'SLOW' | 'NORMAL' | 'FAST' {
  return brawler.mobility ?? 'NORMAL';
}

/**
 * Returns a ReasonTag for Buffie meta tier boosts.
 */
export function buffieTierReasonTag(tier: 'S' | 'A' | 'B'): ReasonTag {
  return {
    label: `${tier}-Tier Buffie`,
    impact: 'POSITIVE',
    delta: tier === 'S' ? 0.055 : 0.025,
  };
}

/**
 * Returns a ReasonTag for Heist safe DPS.
 */
export function heistSafeDpsReasonTag(dps: 1 | 2 | 3 | 4 | 5): ReasonTag {
  return {
    label: `Heist Safe ${dps >= 4 ? 'Rusher' : 'DPS'}`,
    impact: 'POSITIVE',
    delta: dps >= 4 ? 0.035 : 0.015,
  };
}

/**
 * Returns a ReasonTag for Heist safe dive.
 */
export function heistSafeDiveReasonTag(): ReasonTag {
  return {
    label: 'Heist Safe Dive',
    impact: 'POSITIVE',
    delta: 0.025,
  };
}

/**
 * Returns a ReasonTag for punishing slow comps with Bo.
 */
export function punishesSlowCompsReasonTag(): ReasonTag {
  return {
    label: 'Punishes Slow Comps',
    impact: 'POSITIVE',
    delta: 0.035,
  };
}