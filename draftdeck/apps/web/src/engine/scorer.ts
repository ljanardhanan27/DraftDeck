import type {
  BanRecommendation,
  BrawlerArchetype,
  BrawlerStaticMeta,
  CompVulnerabilityAlert,
  DraftCoachSummary,
  DraftState,
  MapStaticMeta,
  MetaSnapshot,
  PlayerProfile,
  ReasonTag,
  Recommendation,
  TeamSide,
} from '../types/draft';
import {
  getSafeDps,
  getMobility,
  heistSafeDpsReasonTag,
  heistSafeDiveReasonTag,
  punishesSlowCompsReasonTag,
} from './buffieMeta';
import {
  getBrawlerTrend,
  getTrendReasonTag,
} from './trendAnalyzer';
import {
  getMapArchetypeBonus,
  archetypeBonusToScore,
  getArchetypeBonusReason,
} from './mapArchetypeWeights';
import {
  computeDynamicBuffieTier,
  getDynamicBuffieScoreDelta,
  getDynamicBuffieReasonTag,
} from './dynamicBuffieTier';
import {
  getEnemyPredictedWeakness,
} from './enemyCompPredictor';

const WEIGHTS = {
  meta: 0.22,
  counter: 0.23,
  synergy: 0.13,
  pickOrder: 0.11,
  compBalance: 0.09,
  personalization: 0.07,
  trend: 0.05,
  mapArchetype: 0.10,
} as const;

/** Fallback counter rules when empirical sample size < 30 games */
const ARCHETYPE_COUNTERS: Record<BrawlerArchetype, BrawlerArchetype[]> = {
  TANK_COUNTER: ['TANK', 'ASSASSIN'],
  ASSASSIN: ['THROWER', 'SNIPER', 'SUPPORT'],
  SNIPER: ['TANK_COUNTER', 'CONTROLLER', 'DAMAGE_DEALER'],
  THROWER: ['CONTROLLER', 'TANK_COUNTER', 'SNIPER'],
  WALLBREAKER: ['THROWER', 'TANK'],
  TANK: ['ASSASSIN', 'SNIPER'],
  CONTROLLER: ['TANK', 'ASSASSIN'],
  SUPPORT: [],
  DAMAGE_DEALER: ['TANK'],
};

/** Returns the 6-slot snake order [slot1..slot6] */
export function getSnakePickOrder(firstPickTeam: TeamSide): TeamSide[] {
  const second: TeamSide = firstPickTeam === 'BLUE' ? 'RED' : 'BLUE';
  return [firstPickTeam, second, second, firstPickTeam, firstPickTeam, second];
}

/** Returns 1-indexed pick slot (1..6) and which team is currently picking */
export function getCurrentPickContext(state: DraftState): {
  slot: number;
  activeTeam: TeamSide | null;
  allies: number[];
  enemies: number[];
} {
  const totalPicks = state.bluePicks.length + state.redPicks.length;
  if (totalPicks >= 6) {
    return { slot: 7, activeTeam: null, allies: [], enemies: [] };
  }
  const order = getSnakePickOrder(state.firstPickTeam);
  const activeTeam = order[totalPicks]!;
  return {
    slot: totalPicks + 1,
    activeTeam,
    allies: activeTeam === 'BLUE' ? state.bluePicks : state.redPicks,
    enemies: activeTeam === 'BLUE' ? state.redPicks : state.bluePicks,
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function getArchetypeDelta(a: BrawlerStaticMeta, b: BrawlerStaticMeta): number {
  let score = 0;
  for (const archA of a.archetypes) {
    for (const archB of b.archetypes) {
      if (ARCHETYPE_COUNTERS[archA]?.includes(archB)) score += 0.045;
      if (ARCHETYPE_COUNTERS[archB]?.includes(archA)) score -= 0.045;
    }
  }
  return clamp(score, -0.09, 0.09);
}

/** Main Pick Recommendation Engine (Pure, deterministic, <5ms client-side) */
export function recommendPicks(
  state: DraftState,
  snapshot: MetaSnapshot,
  brawlers: Record<number, BrawlerStaticMeta>,
  maps: Record<number, MapStaticMeta>,
  player?: PlayerProfile,
  skipEnemyPrediction = false
): Recommendation[] {
  const ctx = getCurrentPickContext(state);
  if (!ctx.activeTeam) return [];

  const mapMeta = maps[state.mapId];
  const mapStatsList = snapshot.mapMeta[String(state.mapId)]?.[state.rankTier] ?? [];
  const mapStatsById = new Map(mapStatsList.map((s) => [s.brawlerId, s]));

  const unavailable = new Set([
    ...state.blueBans,
    ...state.redBans,
    ...state.globalBans,
    ...state.bluePicks,
    ...state.redPicks,
  ]);

  const results: Recommendation[] = [];

  for (const brawler of Object.values(brawlers)) {
    if (unavailable.has(brawler.id)) continue;

    const reasons: ReasonTag[] = [];
    const rosterEntry = player?.roster[brawler.id];
    const isOwnedAndLeveled = player
      ? Boolean(rosterEntry && rosterEntry.power >= state.minPowerLevel)
      : true;

    if (player && state.hideUnderleveled && !isOwnedAndLeveled && ctx.activeTeam === 'BLUE') {
      continue;
    }

    // 1. Map & Rank Meta Score (with dynamic buffie tier + map archetype bonus)
    const stat = mapStatsById.get(brawler.id);
    const wrDelta = stat ? stat.winRate - 0.5 : 0;
    const prBonus = stat ? Math.min(stat.pickRate * 0.4, 0.05) : 0;

    // Dynamic Buffie Tier: computed from live stats, falls back to static
    const dynamicBuffieTier = computeDynamicBuffieTier(brawler, stat);
    const isDynamicBuffie = Boolean(stat && stat.games >= 30);
    const buffieScoreDelta = getDynamicBuffieScoreDelta(dynamicBuffieTier);
    const isLowSample = !stat || stat.games < 30;
    const buffieMetaFloor = (dynamicBuffieTier === 'S' || dynamicBuffieTier === 'A') && isLowSample ? 0.72 : 0;
    const metaScore = clamp(
      Math.max(0.5 + wrDelta * 3.2 + prBonus, buffieMetaFloor),
      0,
      1
    );
    if (stat && stat.winRate >= 0.54) {
      reasons.push({
        label: `${(stat.winRate * 100).toFixed(1)}% Map WR`,
        impact: 'POSITIVE',
        delta: wrDelta,
      });
    }
    const buffieReason = getDynamicBuffieReasonTag(dynamicBuffieTier, isDynamicBuffie);
    if (buffieReason) reasons.push(buffieReason);

    // Map Archetype Bonus: how much this map favors this brawler's archetypes
    const mapArchetypeBonus = getMapArchetypeBonus(brawler, mapMeta);
    const mapArchetypeScore = archetypeBonusToScore(mapArchetypeBonus);
    const archetypeReason = getArchetypeBonusReason(brawler, mapMeta);
    if (archetypeReason) reasons.push(archetypeReason);

    // Patch Recency Boost: Small boost for brawlers changed in latest balance patch
    let patchBoost = 0;
    const changedBrawlers = snapshot.changedBrawlers ?? [];
    const postPatchMatches = snapshot.postPatchMatches ?? 0;
    const isRecentPatch = postPatchMatches > 0 && changedBrawlers.length > 0;
    if (isRecentPatch && changedBrawlers.includes(brawler.id)) {
      const dataConfidence = Math.min(postPatchMatches / 500, 1);
      patchBoost = 0.03 + dataConfidence * 0.05;
      reasons.push({
        label: `Patch ${snapshot.patchVersion ?? "recent"} Changes`,
        impact: "POSITIVE",
        delta: patchBoost,
      });
    }

    // Trend Score: Week-over-week rising/falling signals
    let trendScore = 0.5;
    const trendSignal = getBrawlerTrend(snapshot, state.mapId, state.rankTier, brawler.id);
    if (trendSignal) {
      const { trend, magnitude } = trendSignal;
      const trendValue =
        trend === 'RISING_WR' || trend === 'RISING_PR' || trend === 'META_DEFINING'
          ? 0.5 + magnitude * 0.4
          : 0.5 - magnitude * 0.3;
      trendScore = clamp(trendValue, 0, 1);
      reasons.push(getTrendReasonTag(trendSignal));
    }

    // 2. Counter Score vs Enemies
    let counterDeltaSum = 0;
    for (const enemyId of ctx.enemies) {
      const enemy = brawlers[enemyId];
      if (!enemy) continue;
      const empirical = snapshot.counters[`${brawler.id}:${enemyId}`];
      const delta =
        empirical && empirical.games >= 30
          ? empirical.delta
          : getArchetypeDelta(brawler, enemy);
      counterDeltaSum += delta;

      if (delta >= 0.045) {
        reasons.push({ label: `Counters ${enemy.name}`, impact: 'POSITIVE', delta });
      } else if (delta <= -0.045) {
        reasons.push({ label: `Weak vs ${enemy.name}`, impact: 'NEGATIVE', delta });
      }
    }
    const avgCounterDelta = ctx.enemies.length ? counterDeltaSum / ctx.enemies.length : 0;
    const counterScore = clamp(0.5 + avgCounterDelta * 4.0, 0, 1);

    // 3. Synergy Score with Allies
    let synergyDeltaSum = 0;
    for (const allyId of ctx.allies) {
      const key = `${Math.min(brawler.id, allyId)}:${Math.max(brawler.id, allyId)}`;
      const empirical = snapshot.synergies[key];
      const delta = empirical && empirical.games >= 25 ? empirical.delta : 0;
      synergyDeltaSum += delta;
      if (delta >= 0.035 && brawlers[allyId]) {
        reasons.push({ label: `Synergy w/ ${brawlers[allyId]!.name}`, impact: 'POSITIVE', delta });
      }
    }
    const avgSynergyDelta = ctx.allies.length ? synergyDeltaSum / ctx.allies.length : 0;
    const synergyScore = clamp(0.5 + avgSynergyDelta * 4.0, 0, 1);

    // 4. Pick-Order Safety (Early Blind Safety vs. 6th-Pick Specialists)
    // Enhanced for slots 3-4: predict enemy comp to punish missing answers
    let pickOrderScore = 0.5;
    if (ctx.slot <= 2) {
      pickOrderScore = clamp(0.2 + brawler.blindPickSafety * 0.8, 0, 1);
      if (brawler.blindPickSafety >= 0.75) {
        reasons.push({ label: 'Safe Early Pick', impact: 'POSITIVE', delta: 0.05 });
      } else if (brawler.blindPickSafety <= 0.35) {
        reasons.push({ label: 'Risky Early Pick', impact: 'NEGATIVE', delta: -0.06 });
      }
    } else if (ctx.slot === 3 || ctx.slot === 4) {
      // Mid-draft: use enemy comp prediction to find punish opportunities
      let enemyWeakness = null;
      if (!skipEnemyPrediction) {
        enemyWeakness = getEnemyPredictedWeakness(state, snapshot, brawlers, maps);
      }
      const canPunishWeakness = enemyWeakness && (
        (enemyWeakness.type === 'NO_ANTI_AGGRO' && (brawler.archetypes.includes('ASSASSIN') || brawler.archetypes.includes('TANK'))) ||
        (enemyWeakness.type === 'NO_WALLBREAK' && brawler.archetypes.includes('THROWER')) ||
        (enemyWeakness.type === 'NO_BUSH_SCOUT' && brawler.hasBushScout)
      );

      if (canPunishWeakness && enemyWeakness) {
        pickOrderScore = 0.9;
        reasons.push({
          label: `Punishes Enemy ${enemyWeakness.type.replace('NO_', '').replace('_', ' ')}`,
          impact: 'POSITIVE',
          delta: 0.08 * enemyWeakness.severity,
        });
      } else {
        // Standard mid-draft safety
        pickOrderScore = clamp(0.3 + brawler.blindPickSafety * 0.6, 0, 1);
      }
    } else if (ctx.slot === 6) {
      const enemyHasAntiAggro = ctx.enemies.some((id) => brawlers[id]?.hasAntiAggro);
      const enemyHasWallbreak = ctx.enemies.some((id) => brawlers[id]?.hasWallbreak);
      const isAggroSpecialist =
        brawler.archetypes.includes('ASSASSIN') || brawler.archetypes.includes('TANK');
      const isThrower = brawler.archetypes.includes('THROWER');

      if (isAggroSpecialist && !enemyHasAntiAggro) {
        pickOrderScore = 0.95;
        reasons.push({ label: 'Free Last Pick (No Anti-Aggro)', impact: 'POSITIVE', delta: 0.09 });
      } else if (isThrower && !enemyHasWallbreak && (mapMeta?.traits.wallDensity ?? 0) >= 3) {
        pickOrderScore = 0.95;
        reasons.push({ label: 'Free Last Pick (No Wallbreak)', impact: 'POSITIVE', delta: 0.09 });
      } else {
        pickOrderScore = 0.6;
      }
    }

    // 5. Comp Balance & Map Traits
    let compScore = 0.55;
    const allyMeta = ctx.allies
      .map((id) => brawlers[id])
      .filter((x): x is BrawlerStaticMeta => Boolean(x));
    const allyMidCount = allyMeta.filter((a) => a.preferredLane === 'MID').length;
    const allyThrowerCount = allyMeta.filter((a) => a.archetypes.includes('THROWER')).length;

    if (brawler.preferredLane === 'MID' && allyMidCount >= 1) {
      compScore -= 0.3;
      reasons.push({ label: 'Duplicate Mid Role', impact: 'NEGATIVE', delta: -0.05 });
    }
    if (brawler.archetypes.includes('THROWER') && allyThrowerCount >= 1) {
      compScore -= 0.35;
      reasons.push({ label: 'Double Thrower Risk', impact: 'NEGATIVE', delta: -0.06 });
    }
    if (mapMeta && mapMeta.traits.bushDensity >= 4) {
      const teamHasScout = allyMeta.some((a) => a.hasBushScout);
      if (!teamHasScout && brawler.hasBushScout) {
        compScore += 0.25;
        reasons.push({ label: 'Vision / Bush Control', impact: 'POSITIVE', delta: 0.04 });
      }
    }

    // Heist safe pressure: by Pick 2/3, a team without safe DPS is losing the DPS race.
    const isHeist = mapMeta?.mode === 'heist';
    const candidateSafeDps = getSafeDps(brawler);
    const allyHasHighSafeDps = allyMeta.some((a) => getSafeDps(a) >= 4);
    const hasSafeDive = brawler.gimmickTags?.includes('HEIST_SAFE_DIVE') ?? false;
    const enemyHasAntiAggro = ctx.enemies.some((id) => brawlers[id]?.hasAntiAggro);
    let heistScoreDelta = 0;

    if (isHeist && ctx.allies.length >= 1 && ctx.allies.length < 3) {
      if (candidateSafeDps >= 4) {
        compScore += 0.35;
        heistScoreDelta += 0.045;
        reasons.push(heistSafeDpsReasonTag(candidateSafeDps));
      } else if (!allyHasHighSafeDps) {
        compScore -= 0.25;
        heistScoreDelta -= 0.02;
        reasons.push({ label: 'No Safe DPS', impact: 'NEGATIVE', delta: -0.045 });
      }

      if (hasSafeDive && !enemyHasAntiAggro) {
        compScore += 0.2;
        heistScoreDelta += 0.02;
        reasons.push(heistSafeDiveReasonTag());
      }
    }

    // Bo's mines punish slow, dash-less comps on lane/chokepoint maps.
    const hasMineTrap = brawler.gimmickTags?.includes('MINE_TRAP_CONTROL') ?? false;
    const isChokeMap =
      (mapMeta?.traits.wallDensity ?? 0) >= 3 || (mapMeta?.traits.bushDensity ?? 0) >= 3;
    const slowOrNormalEnemies = ctx.enemies.filter((id) => {
      const enemy = brawlers[id];
      if (!enemy) return false;
      const mobility = getMobility(enemy);
      return mobility === 'SLOW' || mobility === 'NORMAL';
    }).length;

    if (hasMineTrap && slowOrNormalEnemies >= 2 && isChokeMap) {
      compScore += 0.35;
      reasons.push(punishesSlowCompsReasonTag());
    }

    compScore = clamp(compScore, 0, 1);

    // 6. Personalization (Playstyle + Skill Floor + Power Level)
    let personalScore = 0.5;
    const styleMatch = brawler.playstyles.some((s) => state.preferredPlaystyles.includes(s));
    if (styleMatch) {
      personalScore += 0.25;
      reasons.push({ label: 'Matches Your Style', impact: 'POSITIVE', delta: 0.03 });
    }
    if (state.rankTier === 'LOW' && brawler.skillFloor >= 4) {
      personalScore -= 0.25;
      reasons.push({ label: 'High Skill Floor', impact: 'NEGATIVE', delta: -0.03 });
    }
    if (player && ctx.activeTeam === 'BLUE' && rosterEntry) {
      if (rosterEntry.power === 11) {
        personalScore += 0.2;
        reasons.push({ label: 'Your Power 11', impact: 'POSITIVE', delta: 0.03 });
      } else if (rosterEntry.power < state.minPowerLevel) {
        personalScore -= 0.45;
        reasons.push({ label: `Power ${rosterEntry.power} Only`, impact: 'NEGATIVE', delta: -0.07 });
      }
    }
    personalScore = clamp(personalScore, 0, 1);

    const rawTotal =
      metaScore * WEIGHTS.meta +
      counterScore * WEIGHTS.counter +
      synergyScore * WEIGHTS.synergy +
      pickOrderScore * WEIGHTS.pickOrder +
      compScore * WEIGHTS.compBalance +
      personalScore * WEIGHTS.personalization +
      trendScore * WEIGHTS.trend +
      mapArchetypeScore * WEIGHTS.mapArchetype +
      buffieScoreDelta +
      heistScoreDelta +
      patchBoost;

    results.push({
      brawlerId: brawler.id,
      score: Math.round(rawTotal * 100),
      recommendedLane: brawler.preferredLane,
      isOwnedAndLeveled,
      playerPowerLevel: rosterEntry?.power,
      reasons: reasons.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 3),
      breakdown: {
        meta: Math.round(metaScore * 100),
        counter: Math.round(counterScore * 100),
        synergy: Math.round(synergyScore * 100),
        pickOrder: Math.round(pickOrderScore * 100),
        compBalance: Math.round(compScore * 100),
        personalization: Math.round(personalScore * 100),
        trend: Math.round(trendScore * 100),
        mapArchetype: Math.round(mapArchetypeScore * 100),
      },
    });
  }

  return results.sort((a, b) => b.score - a.score);
}

/** Ban Phase Recommendations (accounts for who holds 1st pick!) */
export function recommendBans(
  state: DraftState,
  snapshot: MetaSnapshot,
  brawlers: Record<number, BrawlerStaticMeta>
): BanRecommendation[] {
  const stats = snapshot.mapMeta[String(state.mapId)]?.[state.rankTier] ?? [];
  const unavailable = new Set([...state.blueBans, ...state.globalBans]);
  const weHaveFirstPick = state.firstPickTeam === 'BLUE';

  const changedBrawlers = new Set(snapshot.changedBrawlers ?? []);
  const postPatchMatches = snapshot.postPatchMatches ?? 0;
  const isRecentPatch = postPatchMatches > 0 && changedBrawlers.size > 0;

  const ranked = stats
    .filter((s) => !unavailable.has(s.brawlerId) && brawlers[s.brawlerId])
    .map((s) => {
      const dominance = Math.max(0, s.winRate - 0.5) * Math.sqrt(s.pickRate);
      // Patch awareness: boost recently changed brawlers that are performing well
      let patchBoost = 0;
      if (isRecentPatch && changedBrawlers.has(s.brawlerId) && s.winRate > 0.52) {
        const dataConfidence = Math.min(postPatchMatches / 500, 1);
        patchBoost = dominance * 0.15 * dataConfidence; // Up to 15% boost
      }

      // Meta-warping detection: WR > 55% AND PR > 25% = must-ban if enemy has 1st pick
      let metaWarpingBoost = 0;
      const isMetaWarping = s.winRate > 0.55 && s.pickRate > 0.25;
      if (isMetaWarping && !weHaveFirstPick) {
        metaWarpingBoost = dominance * 0.5; // 50% boost for meta-warping brawlers
      }

      return { stat: s, dominance: dominance + patchBoost + metaWarpingBoost, isMetaWarping };
    })
    .sort((a, b) => b.dominance - a.dominance);

  return ranked
    .slice(0, 8)
    .map((item, idx) => {
      const leaveOpenPenalty = weHaveFirstPick && idx === 0 ? 0.55 : 1.0;
      const isMetaWarping = item.isMetaWarping && !weHaveFirstPick;
      return {
        brawlerId: item.stat.brawlerId,
        priority: Math.round(item.dominance * 1000 * leaveOpenPenalty),
        reason:
          weHaveFirstPick && idx === 0
            ? 'Consider leaving open for your 1st Pick'
            : isMetaWarping
              ? '🚨 META-WARPING: Must ban if enemy has 1st pick!'
              : weHaveFirstPick
                ? 'Blocks strong enemy 2nd/3rd pick'
                : 'Denies S-tier enemy 1st Pick',
      };
    })
    .sort((a, b) => b.priority - a.priority);
}

/**
 * Surfaces composition holes once Blue has committed at least two picks.
 *
 * Pure and deterministic; it only inspects static brawler flags and map traits and does
 * not alter any recommendation scores.
 */
export function getCompVulnerabilities(
  state: DraftState,
  brawlers: Record<number, BrawlerStaticMeta>,
  maps: Record<number, MapStaticMeta>
): CompVulnerabilityAlert[] {
  if (state.bluePicks.length < 2) return [];

  const blue = state.bluePicks
    .map((brawlerId) => brawlers[brawlerId])
    .filter((brawler): brawler is BrawlerStaticMeta => Boolean(brawler));

  const alerts: CompVulnerabilityAlert[] = [];

  if (!blue.some((brawler) => brawler.hasAntiAggro)) {
    alerts.push({
      id: 'NO_ANTI_AGGRO',
      severity: 'WARNING',
      message: 'Warning: Vulnerable to 6th-pick Assassin — prioritize knockback/stun',
    });
  }

  const map = maps[state.mapId];
  const isHighWallMap = (map?.traits.wallDensity ?? 0) >= 3;
  if (isHighWallMap && !blue.some((brawler) => brawler.hasWallbreak)) {
    alerts.push({
      id: 'NO_WALLBREAK',
      severity: 'WARNING',
      message: 'Warning: Vulnerable to wall-heavy comps — prioritize wallbreak',
    });
  }

  return alerts;
}

/**
 * Returns the strongest still-available brawler on the selected map, used to make the
 * coach fallback concrete without adding UI state.
 */
function topAvailableMetaBrawler(
  state: DraftState,
  snapshot: MetaSnapshot,
  brawlers: Record<number, BrawlerStaticMeta>
): string | null {
  const stats = snapshot.mapMeta[String(state.mapId)]?.[state.rankTier] ?? [];
  const unavailable = new Set([
    ...state.blueBans,
    ...state.redBans,
    ...state.globalBans,
    ...state.bluePicks,
    ...state.redPicks,
  ]);

  const ranked = [...stats].sort(
    (a, b) =>
      b.winRate - a.winRate ||
      b.pickRate - a.pickRate ||
      b.games - a.games ||
      a.brawlerId - b.brawlerId
  );

  for (const stat of ranked) {
    if (unavailable.has(stat.brawlerId)) continue;
    const brawler = brawlers[stat.brawlerId];
    if (brawler) return brawler.name;
  }

  return null;
}

/**
 * Casual, plain-English coaching for the current draft.
 *
 * Pure and deterministic: only static brawler flags, map traits, and the public meta
 * snapshot are inspected. It intentionally avoids scores so it can be read at a glance
 * during a 15-second pick timer.
 */
export function buildDraftCoachSummary(
  state: DraftState,
  snapshot: MetaSnapshot,
  brawlers: Record<number, BrawlerStaticMeta>,
  maps: Record<number, MapStaticMeta>
): DraftCoachSummary {
  const map = maps[state.mapId];
  const mode = map?.mode;
  const isHeist = mode === 'heist';
  const isHighWall = (map?.traits.wallDensity ?? 0) >= 3;
  const isBushy = (map?.traits.bushDensity ?? 0) >= 4;

  const blue = state.bluePicks
    .map((brawlerId) => brawlers[brawlerId])
    .filter((brawler): brawler is BrawlerStaticMeta => Boolean(brawler));
  const red = state.redPicks
    .map((brawlerId) => brawlers[brawlerId])
    .filter((brawler): brawler is BrawlerStaticMeta => Boolean(brawler));

  const blueSafeDps = blue.length ? Math.max(...blue.map(getSafeDps)) : 0;
  const enemySafeDps = red.length ? Math.max(...red.map(getSafeDps)) : 0;
  const blueHasAntiAggro = blue.some((brawler) => brawler.hasAntiAggro);
  const blueHasWallbreak = blue.some((brawler) => brawler.hasWallbreak);
  const blueHasScout = blue.some((brawler) => brawler.hasBushScout);
  const enemyHasAntiAggro = red.some((brawler) => brawler.hasAntiAggro);
  const enemyHasWallbreak = red.some((brawler) => brawler.hasWallbreak);
  const enemyHasAssassin = red.some((brawler) =>
    brawler.archetypes.includes('ASSASSIN')
  );
  const enemyHasThrower = red.some((brawler) =>
    brawler.archetypes.includes('THROWER')
  );
  const slowEnemies = red.filter((brawler) => {
    const mobility = getMobility(brawler);
    return mobility === 'SLOW' || mobility === 'NORMAL';
  }).length;

  let suggestedRoleCallout: string;
  if (isHeist && blueSafeDps < 4) {
    suggestedRoleCallout = 'Pick a Safe Rusher (4+ safe damage)';
  } else if (enemyHasAssassin && !blueHasAntiAggro) {
    suggestedRoleCallout = 'Pick a Tank Counter / Anti-Aggro';
  } else if (isHighWall && !blueHasWallbreak) {
    suggestedRoleCallout = 'Pick a Wallbreaker';
  } else if (isBushy && !blueHasScout) {
    suggestedRoleCallout = 'Pick a Bush Scout';
  } else {
    const topMeta = topAvailableMetaBrawler(state, snapshot, brawlers);
    suggestedRoleCallout = topMeta
      ? `Pick a flexible controller (e.g., ${topMeta})`
      : 'Pick a flexible lane controller';
  }

  let yourWeakness: string;
  if (isHeist && blueSafeDps < 4) {
    yourWeakness = 'Low Heist safe damage — you need a DPS or dive brawler.';
  } else if (blue.length === 0) {
    yourWeakness = 'No picks yet — start with a safe, flexible brawler.';
  } else if (!blueHasAntiAggro) {
    yourWeakness = 'No anti-aggro — vulnerable to Assassins.';
  } else if (isHighWall && !blueHasWallbreak) {
    yourWeakness = 'No wallbreak — enemy walls will stall your push.';
  } else if (isBushy && !blueHasScout) {
    yourWeakness = 'No bush vision — you are walking into ambushes.';
  } else {
    yourWeakness = 'Your comp is balanced — no glaring hole right now.';
  }

  let enemyWeakness: string;
  if (red.length === 0) {
    enemyWeakness = 'Enemy has not picked yet — keep your options flexible.';
  } else if (slowEnemies >= 2 && !enemyHasWallbreak) {
    enemyWeakness = 'Enemy is slow & lacks wallbreak — Bo mines or Throwers dominate.';
  } else if (!enemyHasAntiAggro) {
    enemyWeakness = 'Enemy has 0 anti-aggro — free Assassin game.';
  } else if (isHeist && enemySafeDps < 4) {
    enemyWeakness = 'Enemy lacks safe burst — out-DPS them at the safe.';
  } else if (enemyHasThrower && !blueHasWallbreak) {
    enemyWeakness = 'Enemy throwers are exposed — dive them with an Assassin.';
  } else if (slowEnemies === 0) {
    enemyWeakness = 'Enemy is highly mobile — use walls and mines to slow their engage.';
  } else {
    enemyWeakness = 'Enemy comp is stable — win the first lane fight and snowball.';
  }

  let playstyleTip: string;
  if (isHeist && blueSafeDps >= 4) {
    playstyleTip = 'Win lane control first, then rush safe together.';
  } else if (isHeist) {
    playstyleTip = 'Poke from range and look for a dive window before their safe DPS scales.';
  } else if (mode === 'gemGrab') {
    playstyleTip = 'Control the middle gem spawn and reset only when ahead.';
  } else if (mode === 'hotZone') {
    playstyleTip = 'Contest the zone as a trio and trade health for ticks.';
  } else if (mode === 'brawlBall') {
    playstyleTip = 'Clear walls early and push the ball after a kill.';
  } else if (mode === 'knockout' || mode === 'bounty') {
    playstyleTip = 'Play for picks and avoid overextending without vision.';
  } else if (isBushy) {
    playstyleTip = 'Play patient poke and hold mid bushes.';
  } else {
    playstyleTip = 'Group up, take one lane, and convert a kill into objective pressure.';
  }

  return { suggestedRoleCallout, yourWeakness, enemyWeakness, playstyleTip };
}
