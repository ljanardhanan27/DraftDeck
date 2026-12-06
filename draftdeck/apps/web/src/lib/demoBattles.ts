import type {
  BrawlerMapStat,
  MapStaticMeta,
  MetaSnapshot,
  NormalizedBattle,
  NormalizedBattlePlayer,
} from '../types/draft';
import { sTierMetaScore } from '../engine/upgradeAdvisor';

const DAY_MS = 86_400_000;

function sortedMapStats(snapshot: MetaSnapshot, mapId: number): BrawlerMapStat[] {
  return [...(snapshot.mapMeta[String(mapId)]?.HIGH ?? [])].sort(
    (a, b) =>
      sTierMetaScore(b) - sTierMetaScore(a) ||
      b.games - a.games ||
      b.winRate - a.winRate ||
      a.brawlerId - b.brawlerId
  );
}

function toPlayer(
  stat: BrawlerMapStat,
  team: 'blue' | 'red',
  slot: number
): NormalizedBattlePlayer {
  return {
    tag: `#DEMO${team === 'blue' ? 'B' : 'R'}${slot}`,
    name: `${team === 'blue' ? 'You' : 'Enemy'} ${slot + 1}`,
    brawlerId: stat.brawlerId,
    power: 11,
    trophies: 1000,
  };
}

/**
 * Deterministic demo battlelog for the existing Demo Profile, so the Review tab can be
 * explored without a live API token. Blue is always the demo player's team.
 */
export function buildDemoBattles(
  snapshot: MetaSnapshot,
  maps: Record<number, MapStaticMeta>,
  reference = new Date()
): NormalizedBattle[] {
  const mapIds = Object.keys(snapshot.mapMeta)
    .map(Number)
    .filter((mapId) => Boolean(maps[mapId]))
    .slice(0, 6);

  const battles: NormalizedBattle[] = [];

  mapIds.forEach((mapId, index) => {
    const pool = sortedMapStats(snapshot, mapId);
    if (pool.length < 6) return;

    const variant = index % 3;
    const middle = Math.floor(pool.length / 2);

    const blue: BrawlerMapStat[] =
      variant === 0
        ? pool.slice(0, 3)
        : variant === 1
          ? pool.slice(-3)
          : pool.slice(middle, middle + 3);
    const red: BrawlerMapStat[] =
      variant === 0
        ? pool.slice(-3)
        : variant === 1
          ? pool.slice(0, 3)
          : pool.slice(middle + 3, middle + 6);

    if (blue.length < 3 || red.length < 3) return;

    const bluePlayers = blue.map((stat, slot) => toPlayer(stat, 'blue', slot));
    const redPlayers = red.map((stat, slot) => toPlayer(stat, 'red', slot));
    const map = maps[mapId]!;

    battles.push({
      matchKey: `demo-${mapId}-${index}`,
      battleTime: new Date(reference.getTime() - (index + 1) * DAY_MS).toISOString(),
      mapId,
      mode: map.mode,
      rankTier: 'HIGH',
      result: index % 2 === 0 ? 'victory' : 'defeat',
      playerBrawlerId: bluePlayers[0]!.brawlerId,
      bluePicks: bluePlayers.map((player) => player.brawlerId),
      redPicks: redPlayers.map((player) => player.brawlerId),
      bluePlayers,
      redPlayers,
    });
  });

  return battles;
}
