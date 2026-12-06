import type {
  BanRecommendation,
  BrawlerArchetype,
  BrawlerStaticMeta,
  CompVulnerabilityAlert,
  DraftState,
  MapStaticMeta,
  MetaSnapshot,
  PlayerProfile,
  ReasonTag,
  Recommendation,
  TeamSide,
} from '../types/draft';

const WEIGHTS = {
  meta: 0.30,
  counter: 0.25,
  synergy: 0.15,
  pickOrder: 0.12,
  compBalance: 0.10,
  personalization: 0.08,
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
  player?: PlayerProfile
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

    // 1. Map & Rank Meta Score
    const stat = mapStatsById.get(brawler.id);
    const wrDelta = stat ? stat.winRate - 0.5 : 0;
    const prBonus = stat ? Math.min(stat.pickRate * 0.4, 0.05) : 0;
    const metaScore = clamp(0.5 + wrDelta * 3.2 + prBonus, 0, 1);
    if (stat && stat.winRate >= 0.54) {
      reasons.push({
        label: `${(stat.winRate * 100).toFixed(1)}% Map WR`,
        impact: 'POSITIVE',
        delta: wrDelta,
      });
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
    let pickOrderScore = 0.5;
    if (ctx.slot <= 2) {
      pickOrderScore = clamp(0.2 + brawler.blindPickSafety * 0.8, 0, 1);
      if (brawler.blindPickSafety >= 0.75) {
        reasons.push({ label: 'Safe Early Pick', impact: 'POSITIVE', delta: 0.05 });
      } else if (brawler.blindPickSafety <= 0.35) {
        reasons.push({ label: 'Risky Early Pick', impact: 'NEGATIVE', delta: -0.06 });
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
      personalScore * WEIGHTS.personalization;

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

  const ranked = stats
    .filter((s) => !unavailable.has(s.brawlerId) && brawlers[s.brawlerId])
    .map((s) => {
      const dominance = Math.max(0, s.winRate - 0.5) * Math.sqrt(s.pickRate);
      return { stat: s, dominance };
    })
    .sort((a, b) => b.dominance - a.dominance);

  return ranked
    .slice(0, 8)
    .map((item, idx) => {
      const leaveOpenPenalty = weHaveFirstPick && idx === 0 ? 0.55 : 1.0;
      return {
        brawlerId: item.stat.brawlerId,
        priority: Math.round(item.dominance * 1000 * leaveOpenPenalty),
        reason:
          weHaveFirstPick && idx === 0
            ? 'Consider leaving open for your 1st Pick'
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
