export type TeamSide = 'BLUE' | 'RED'; // BLUE = Your team, RED = Enemy team
export type DraftFormat = 'RANKED_1221' | 'ESPORTS_GLOBAL' | 'NO_BANS';
export type RankTier = 'LOW' | 'MID' | 'HIGH'; // LOW: Bronze-Gold, MID: Diamond-Mythic, HIGH: Legendary-Masters+
export type LaneRole = 'MID' | 'LANE' | 'FLEX';

export type BrawlerArchetype =
  | 'TANK'
  | 'ASSASSIN'
  | 'SNIPER'
  | 'CONTROLLER'
  | 'THROWER'
  | 'SUPPORT'
  | 'TANK_COUNTER'
  | 'WALLBREAKER'
  | 'DAMAGE_DEALER';

export type PlaystyleTag = 'AGGRO' | 'CONTROL' | 'POKE' | 'BURST' | 'SUPPORT';

export type GameModeId =
  | 'gemGrab'
  | 'brawlBall'
  | 'heist'
  | 'bounty'
  | 'knockout'
  | 'hotZone';

/** Hand-curated + BrawlAPI-enriched brawler metadata */
export interface BrawlerStaticMeta {
  id: number; // Official Supercell ID, e.g., 16000015 (Piper)
  name: string;
  archetypes: BrawlerArchetype[];
  preferredLane: LaneRole;
  playstyles: PlaystyleTag[];
  skillFloor: 1 | 2 | 3 | 4 | 5;
  hasWallbreak: boolean;
  hasAntiAggro: boolean; // Knockback, stun, jump escape, or high burst vs assassins
  hasBushScout: boolean; // Vision gear synergy, wide poke, or reveal mechanics
  blindPickSafety: number; // 0.0 (easily countered) to 1.0 (safe 1st pick)
  buffieTier?: 'S' | 'A' | 'B' | 'NONE';
  safeDps?: 1 | 2 | 3 | 4 | 5;
  mobility?: 'SLOW' | 'NORMAL' | 'FAST';
  gimmickTags?: string[];
}

/** Static map traits for the active Ranked map rotation */
export interface MapStaticMeta {
  id: number; // Official Supercell Map ID, e.g., 15000005
  name: string;
  mode: GameModeId;
  activeInRanked: boolean;
  traits: {
    openness: 1 | 2 | 3 | 4 | 5;
    bushDensity: 1 | 2 | 3 | 4 | 5;
    wallDensity: 1 | 2 | 3 | 4 | 5;
    waterPresence: 1 | 2 | 3 | 4 | 5;
    /** Archetype affinity modifiers for this map (-0.2 to +0.2) */
    archetypeAffinity?: Record<BrawlerArchetype, number>;
  };
}

/** Per-map performance stats generated daily by pipeline/aggregator.py */
export interface BrawlerMapStat {
  brawlerId: number;
  winRate: number; // Bayesian-smoothed 0.0 - 1.0
  pickRate: number; // 0.0 - 1.0 share of picks on this map
  games: number; // Raw match sample size
}

/** Trend data per brawler per map/tier */
export interface BrawlerTrend {
  deltaWR: number;        // recentWR - baselineWR
  deltaPR: number;        // recentPR - baselinePR
  gamesDelta: number;     // recentGames - baselineGames
  recentGames: number;
  baselineGames: number;
  recentWR: number;
  baselineWR: number;
  recentPR: number;
  baselinePR: number;
}

/** Compact JSON artifact committed to apps/web/public/data/meta-snapshot.json */
export interface MetaSnapshot {
  schemaVersion: 1;
  generatedAt: string;
  patchDate: string;
  patchVersion?: string; // e.g., "v58.182" (added in schemaVersion 1, optional for backward compat)
  totalMatchesAnalyzed: number;
  postPatchMatches?: number; // Matches within 14 days of patchDate
  changedBrawlers?: number[]; // Brawler IDs changed in latest patch
  mapMeta: Record<string, Record<RankTier, BrawlerMapStat[]>>;
  /** Empirical matchup deltas (winRate - 0.50), key "brawlerA:brawlerB" */
  counters: Record<string, { delta: number; games: number }>;
  /** Empirical ally synergy deltas (winRate - 0.50), key sorted "minId:maxId" */
  synergies: Record<string, { delta: number; games: number }>;
  /** Week-over-week trend signals per map/tier/brawler */
  trends?: Record<string, Record<RankTier, Record<number, BrawlerTrend>>>;
}

/** Stage 2 ML weights exported by pipeline/train_model.py */
export interface ModelWeightsJSON {
  schemaVersion: 1;
  trainedAt: string;
  embeddingDim: number;
  bias: number;
  brawlerBias: Record<string, number>;
  mapBrawlerWeight: Record<string, Record<string, number>>;
  synergyEmbeddings: Record<string, number[]>;
  counterAttackEmbeddings: Record<string, number[]>;
  counterDefenseEmbeddings: Record<string, number[]>;
}

/** Normalized response returned by apps/worker (/api/player/:tag) */
export interface PlayerProfile {
  tag: string;
  name: string;
  trophies: number;
  fetchedAt: string;
  inferredPlaystyles: PlaystyleTag[];
  roster: Record<
    number,
    {
      power: number;
      trophies: number;
      hasGadget: boolean;
      hasStarPower: boolean;
      hasHypercharge: boolean;
    }
  >;
}

/** One player entry in a normalized Ranked battlelog match. */
export interface NormalizedBattlePlayer {
  tag: string;
  name: string;
  brawlerId: number;
  power: number;
  trophies: number;
}

/**
 * Ranked 3v3 match normalized by the Cloudflare Worker.
 * BLUE is always the queried player's team.
 */
export interface NormalizedBattle {
  matchKey: string;
  battleTime: string | null;
  mapId: number;
  mode: string;
  rankTier: RankTier;
  result: 'victory' | 'defeat' | 'draw';
  playerBrawlerId: number;
  bluePicks: number[];
  redPicks: number[];
  bluePlayers: NormalizedBattlePlayer[];
  redPlayers: NormalizedBattlePlayer[];
}

/** Response returned by GET /api/player/:tag/battles. */
export interface BattleLogResponse {
  tag: string;
  fetchedAt: string;
  battles: NormalizedBattle[];
}

/** Live UI Draft State */
export interface DraftState {
  mapId: number;
  format: DraftFormat;
  firstPickTeam: TeamSide;
  rankTier: RankTier;
  preferredPlaystyles: PlaystyleTag[];
  minPowerLevel: number;
  hideUnderleveled: boolean;
  blueBans: number[]; // Max 3
  redBans: number[]; // Max 3 (can duplicate blueBans in Ranked)
  bluePicks: number[]; // Max 3
  redPicks: number[]; // Max 3
  globalBans: number[]; // Max 2, Esports Global only (match-wide bans)
}

export interface ReasonTag {
  label: string;
  impact: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL';
  delta: number;
}

/**
 * Plain-English coaching summary for the current draft state.
 * Pure, deterministic, and generated from static brawler flags + map traits.
 */
export interface DraftCoachSummary {
  suggestedRoleCallout: string;
  yourWeakness: string;
  enemyWeakness: string;
  playstyleTip: string;
}

export interface Recommendation {
  brawlerId: number;
  score: number; // 0 - 100
  recommendedLane: LaneRole;
  isOwnedAndLeveled: boolean;
  playerPowerLevel?: number;
  reasons: ReasonTag[];
  breakdown: {
    meta: number;
    counter: number;
    synergy: number;
    pickOrder: number;
    compBalance: number;
    personalization: number;
    trend: number;
    mapArchetype: number;
  };
}

export interface BanRecommendation {
  brawlerId: number;
  priority: number;
  reason: string;
}

export type CompVulnerabilityId = 'NO_ANTI_AGGRO' | 'NO_WALLBREAK';

/** Draft-time composition warning surfaced in the recommendation header. */
export interface CompVulnerabilityAlert {
  id: CompVulnerabilityId;
  severity: 'WARNING';
  message: string;
}
