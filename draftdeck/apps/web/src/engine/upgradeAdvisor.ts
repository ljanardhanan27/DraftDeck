import type {
  BrawlerMapStat,
  BrawlerStaticMeta,
  MapStaticMeta,
  MetaSnapshot,
  PlayerProfile,
  RankTier,
} from '../types/draft';

export interface STierBrawler {
  brawlerId: number;
  score: number;
}

export interface STierMapEntry {
  mapId: number;
  mapName: string;
  brawlers: STierBrawler[];
}

export interface UpgradeRecommendation {
  brawlerId: number;
  name: string;
  currentPower: number;
  targetPower: 11;
  /** Number of active Ranked maps where this brawler is a top-3 S-tier pick. */
  mapsUnlocked: number;
  mapNames: string[];
  aggregateStrength: number;
  reason: string;
}

const S_TIER_SIZE = 3;
const DEFAULT_RANK_TIER: RankTier = 'HIGH';

/** Same map meta score the draft engine uses, so "S-tier" matches recommendation strength. */
export function sTierMetaScore(stat: BrawlerMapStat): number {
  return 0.5 + (stat.winRate - 0.5) * 3.2 + Math.min(stat.pickRate * 0.4, 0.05);
}

/**
 * Selects the top-3 S-tier brawlers on every active Ranked map.
 * Deterministic tie-breaks: meta score, sample size, win rate, then brawler ID.
 */
export function getSTierByMap(
  snapshot: MetaSnapshot,
  maps: Record<number, MapStaticMeta>,
  brawlers: Record<number, BrawlerStaticMeta>,
  rankTier: RankTier = DEFAULT_RANK_TIER
): STierMapEntry[] {
  const result: STierMapEntry[] = [];

  for (const [rawMapId, tiers] of Object.entries(snapshot.mapMeta)) {
    const mapId = Number(rawMapId);
    const map = maps[mapId];
    if (!map || !map.activeInRanked) continue;

    const stats = tiers[rankTier] ?? [];

    const top = stats
      .filter((stat) => Boolean(brawlers[stat.brawlerId]))
      .map((stat) => ({ brawlerId: stat.brawlerId, score: sTierMetaScore(stat), stat }))
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.stat.games - a.stat.games ||
          b.stat.winRate - a.stat.winRate ||
          a.brawlerId - b.brawlerId
      )
      .slice(0, S_TIER_SIZE)
      .map((entry) => ({ brawlerId: entry.brawlerId, score: entry.score }));

    if (top.length > 0) {
      result.push({
        mapId,
        mapName: map.name,
        brawlers: top,
      });
    }
  }

  return result.sort((a, b) => a.mapId - b.mapId);
}

/**
 * Recommends the Top N owned brawlers below Power 11 whose upgrade unlocks the most
 * active Ranked maps where they are a top-3 S-tier pick.
 *
 * Deterministic priority: maps unlocked, aggregate meta strength, bigger upgrade gap
 * (lower current power), then brawler ID.
 */
export function recommendUpgrades(
  profile: PlayerProfile,
  snapshot: MetaSnapshot,
  brawlers: Record<number, BrawlerStaticMeta>,
  maps: Record<number, MapStaticMeta>,
  limit = 5
): UpgradeRecommendation[] {
  const sTierByMap = getSTierByMap(snapshot, maps, brawlers);
  const coverage = new Map<
    number,
    { mapsUnlocked: number; mapNames: string[]; aggregateStrength: number }
  >();

  for (const mapEntry of sTierByMap) {
    for (const sTier of mapEntry.brawlers) {
      const current = coverage.get(sTier.brawlerId) ?? {
        mapsUnlocked: 0,
        mapNames: [],
        aggregateStrength: 0,
      };

      coverage.set(sTier.brawlerId, {
        mapsUnlocked: current.mapsUnlocked + 1,
        mapNames: [...current.mapNames, mapEntry.mapName],
        aggregateStrength: current.aggregateStrength + sTier.score,
      });
    }
  }

  return Object.entries(profile.roster)
    .map(([rawId, entry]) => ({ brawlerId: Number(rawId), entry }))
    .filter(
      ({ brawlerId, entry }) =>
        Boolean(brawlers[brawlerId]) &&
        entry.power < 11 &&
        (coverage.get(brawlerId)?.mapsUnlocked ?? 0) > 0
    )
    .map(({ brawlerId, entry }) => {
      const stats = coverage.get(brawlerId)!;
      const name = brawlers[brawlerId]!.name;
      const preview = stats.mapNames.slice(0, 3).join(', ');
      const more =
        stats.mapNames.length > 3 ? ` +${stats.mapNames.length - 3} more` : '';

      return {
        brawlerId,
        name,
        currentPower: entry.power,
        targetPower: 11 as const,
        mapsUnlocked: stats.mapsUnlocked,
        mapNames: stats.mapNames,
        aggregateStrength: Math.round(stats.aggregateStrength * 1000) / 1000,
        reason: `S-tier on ${stats.mapsUnlocked} active Ranked map${
          stats.mapsUnlocked === 1 ? '' : 's'
        }: ${preview}${more}`,
      };
    })
    .sort(
      (a, b) =>
        b.mapsUnlocked - a.mapsUnlocked ||
        b.aggregateStrength - a.aggregateStrength ||
        a.currentPower - b.currentPower ||
        a.brawlerId - b.brawlerId
    )
    .slice(0, Math.max(0, limit));
}
