import type { BrawlerStaticMeta, PlaystyleTag, PlayerProfile } from '../types/draft';

/** Deterministic tie-break order for inferred playstyles. */
const PLAYSTYLE_ORDER: PlaystyleTag[] = ['AGGRO', 'CONTROL', 'POKE', 'BURST', 'SUPPORT'];

const DEFAULT_TOP_N = 12;

/**
 * Infers the player's top two playstyles from their highest-trophy brawlers.
 *
 * Each brawler's playstyles contribute its trophy count as weight, so a
 * 1,200-trophy Piper counts more than a 200-trophy Piper. Unknown brawler IDs
 * are ignored. Ties are broken by PLAYSTYLE_ORDER for deterministic output.
 *
 * Pure function: same input always yields the same output.
 */
export function inferPlaystyles(
  profile: Pick<PlayerProfile, 'roster'>,
  brawlers: Record<number, BrawlerStaticMeta>,
  topN = DEFAULT_TOP_N
): PlaystyleTag[] {
  const ranked = Object.entries(profile.roster)
    .map(([rawId, entry]) => ({
      id: Number(rawId),
      trophies: entry.trophies,
    }))
    .sort((a, b) => b.trophies - a.trophies || a.id - b.id)
    .slice(0, Math.max(0, topN));

  const weights = new Map<PlaystyleTag, number>();

  for (const { id, trophies } of ranked) {
    const brawler = brawlers[id];
    if (!brawler) continue;

    const weight = Math.max(1, trophies);
    for (const style of brawler.playstyles) {
      weights.set(style, (weights.get(style) ?? 0) + weight);
    }
  }

  return [...weights.entries()]
    .sort(
      (a, b) =>
        b[1] - a[1] || PLAYSTYLE_ORDER.indexOf(a[0]) - PLAYSTYLE_ORDER.indexOf(b[0])
    )
    .slice(0, 2)
    .map(([style]) => style);
}

/** Returns a copy of the profile with `inferredPlaystyles` populated. */
export function withInferredPlaystyles(
  profile: PlayerProfile,
  brawlers: Record<number, BrawlerStaticMeta>
): PlayerProfile {
  return {
    ...profile,
    inferredPlaystyles: inferPlaystyles(profile, brawlers),
  };
}
