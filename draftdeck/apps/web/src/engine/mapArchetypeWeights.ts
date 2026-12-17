import type { BrawlerStaticMeta, MapStaticMeta } from '../types/draft';

/**
 * Computes map-specific archetype bonus for a brawler.
 * Returns a value between -0.2 and +0.2 representing how much this map
 * favors or disfavors the brawler's archetypes.
 */
export function getMapArchetypeBonus(
  brawler: BrawlerStaticMeta,
  map: MapStaticMeta | undefined
): number {
  if (!map?.traits?.archetypeAffinity) return 0;

  let totalBonus = 0;
  let archetypeCount = 0;

  for (const arch of brawler.archetypes) {
    const affinity = map.traits.archetypeAffinity[arch];
    if (typeof affinity === 'number') {
      totalBonus += affinity;
      archetypeCount++;
    }
  }

  // Average across archetypes (some brawlers have multiple)
  return archetypeCount > 0 ? totalBonus / archetypeCount : 0;
}

/**
 * Converts archetype bonus to a 0-1 score component.
 * Neutral (0) = 0.5, max positive (0.2) = 0.9, max negative (-0.2) = 0.1
 */
export function archetypeBonusToScore(bonus: number): number {
  // Map -0.2..0.2 to 0.1..0.9
  return Math.max(0.1, Math.min(0.9, 0.5 + bonus * 2));
}

/**
 * Gets a human-readable reason tag for the archetype bonus.
 */
export function getArchetypeBonusReason(
  brawler: BrawlerStaticMeta,
  map: MapStaticMeta | undefined
): { label: string; impact: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL'; delta: number } | null {
  const bonus = getMapArchetypeBonus(brawler, map);
  if (Math.abs(bonus) < 0.02) return null; // Too small to mention

  const topArchetype = brawler.archetypes[0];
  if (!topArchetype) return null;
  const affinity = map?.traits?.archetypeAffinity?.[topArchetype] ?? 0;

  return {
    label: `${topArchetype} ${affinity > 0 ? 'favored' : 'disfavored'} on ${map?.name ?? 'this map'}`,
    impact: affinity > 0 ? 'POSITIVE' : 'NEGATIVE',
    delta: bonus,
  };
}