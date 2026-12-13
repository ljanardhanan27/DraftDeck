import type {
  DraftState,
  MetaSnapshot,
  BrawlerStaticMeta,
  MapStaticMeta,
} from '../types/draft';
import { recommendPicks, getCurrentPickContext, getSnakePickOrder } from './scorer';

/**
 * Predicts likely enemy picks for remaining draft slots.
 * Uses the same recommendation engine but from enemy's perspective.
 */
export interface PredictedEnemyPick {
  brawlerId: number;
  score: number;
  slot: number; // Which pick slot this prediction is for
}

/**
 * Simulates enemy's remaining picks to predict their composition.
 * Used to score "punish missing answers" more accurately at slots 3-4.
 */
export function predictEnemyComp(
  state: DraftState,
  snapshot: MetaSnapshot,
  brawlers: Record<number, BrawlerStaticMeta>,
  maps: Record<number, MapStaticMeta>,
  maxPredictions = 3
): PredictedEnemyPick[] {
  const ctx = getCurrentPickContext(state);
  if (!ctx.activeTeam) return [];

  // Determine enemy's remaining pick slots
  const snakeOrder = getSnakePickOrder(state.firstPickTeam);
  const totalPicks = state.bluePicks.length + state.redPicks.length;
  
  // Find enemy's remaining slots
  const enemyRemainingSlots: number[] = [];
  for (let i = totalPicks; i < 6; i++) {
    if (snakeOrder[i] !== ctx.activeTeam) {
      enemyRemainingSlots.push(i + 1); // 1-indexed
    }
  }

  if (enemyRemainingSlots.length === 0) return [];

  // Simulate draft state from enemy's perspective
  const predictions: PredictedEnemyPick[] = [];
  
  // Create a simulated draft state for enemy perspective
  const simState: DraftState = {
    ...state,
    // Swap blue/red from enemy's perspective
    bluePicks: ctx.activeTeam === 'RED' ? [...state.redPicks] : [...state.bluePicks],
    redPicks: ctx.activeTeam === 'RED' ? [...state.bluePicks] : [...state.redPicks],
    blueBans: ctx.activeTeam === 'RED' ? [...state.redBans] : [...state.blueBans],
    redBans: ctx.activeTeam === 'RED' ? [...state.blueBans] : [...state.redBans],
    firstPickTeam: ctx.activeTeam === 'RED' ? 'RED' : 'BLUE', // Enemy's perspective
  };

  // For each enemy slot, get their top recommendation
  for (const slot of enemyRemainingSlots.slice(0, maxPredictions)) {
    // Get recommendations for enemy at this slot (skip enemy prediction to avoid recursion)
    const enemyRecs = recommendPicks(simState, snapshot, brawlers, maps, undefined, true);
    
    if (enemyRecs.length > 0) {
      const topPick = enemyRecs[0]!; // Non-null assertion: we checked length > 0
      predictions.push({
        brawlerId: topPick.brawlerId,
        score: topPick.score,
        slot,
      });
      
      // Add this pick to simulation for next slot
      if (ctx.activeTeam === 'RED') {
        simState.redPicks.push(topPick.brawlerId);
      } else {
        simState.bluePicks.push(topPick.brawlerId);
      }
    }
  }

  return predictions;
}

/**
 * Checks if enemy's predicted composition has a specific weakness.
 * Returns the missing counter type if found.
 */
export function getEnemyPredictedWeakness(
  state: DraftState,
  snapshot: MetaSnapshot,
  brawlers: Record<number, BrawlerStaticMeta>,
  maps: Record<number, MapStaticMeta>
): { type: 'NO_ANTI_AGGRO' | 'NO_WALLBREAK' | 'NO_BUSH_SCOUT'; severity: number } | null {
  const predictions = predictEnemyComp(state, snapshot, brawlers, maps);
  
  if (predictions.length === 0) return null;

  const enemyPredicted = predictions.map(p => brawlers[p.brawlerId]).filter(Boolean);
  
  // Check for anti-aggro
  const hasAntiAggro = enemyPredicted.some(b => b?.hasAntiAggro);
  if (!hasAntiAggro) {
    return { type: 'NO_ANTI_AGGRO', severity: 0.8 };
  }

  // Check for wallbreak
  const map = maps[state.mapId];
  const isHighWallMap = (map?.traits.wallDensity ?? 0) >= 3;
  if (isHighWallMap) {
    const hasWallbreak = enemyPredicted.some(b => b?.hasWallbreak);
    if (!hasWallbreak) {
      return { type: 'NO_WALLBREAK', severity: 0.7 };
    }
  }

  // Check for bush scout on bushy maps
  const isBushyMap = (map?.traits.bushDensity ?? 0) >= 4;
  if (isBushyMap) {
    const hasBushScout = enemyPredicted.some(b => b?.hasBushScout);
    if (!hasBushScout) {
      return { type: 'NO_BUSH_SCOUT', severity: 0.5 };
    }
  }

  return null;
}