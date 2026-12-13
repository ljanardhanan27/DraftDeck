# Phase 4: Advanced Draft Intelligence (Buffies, Map Advantage, Enemy Comp Prediction) — COMPLETED

## Objective
Deepen draft intelligence with map-specific archetype weights, dynamic buffie tiers, enemy comp prediction, and meta-warping ban detection — keeping the "buffies/map advantage" features you value while adding next-level logic.

## Files Created/Modified

### New Files
- `apps/web/src/engine/mapArchetypeWeights.ts` — Map-specific archetype affinity bonuses
  - `getMapArchetypeBonus(brawler, map)` — Computes bonus from map traits
  - `archetypeBonusToScore(bonus)` — Converts -0.2..0.2 to 0.1..0.9 score
  - `getArchetypeBonusReason(brawler, map)` — Human-readable reason tag

- `apps/web/src/engine/dynamicBuffieTier.ts` — Data-driven buffie tier computation
  - `computeDynamicBuffieTier(brawler, stat)` — S/A/B/NONE from live WR/PR
  - Formula: `power = (winRate - 0.5) + pickRate * 0.3`
  - Thresholds: S>0.18, A>0.08, B>0.02
  - Falls back to static `buffieTier` when games < 30

- `apps/web/src/engine/enemyCompPredictor.ts` — Predicts enemy composition
  - `predictEnemyComp(state, snapshot, brawlers, maps)` — Simulates enemy remaining picks
  - `getEnemyPredictedWeakness(state, snapshot, brawlers, maps)` — Detects missing anti-aggro/wallbreak/scout
  - Uses `recommendPicks` with `skipEnemyPrediction=true` to avoid recursion

### Modified Files
- `apps/web/src/data/map_traits.json` — Added `archetypeAffinity` to all 69 maps
  - Computed from traits: openness, bushDensity, wallDensity, waterPresence
  - Example: Shooting Star (open) → SNIPER +0.17, THROWER -0.20

- `apps/web/src/types/draft.ts` — Extended types
  - `MapStaticMeta.traits.archetypeAffinity?: Record<BrawlerArchetype, number>`
  - `Recommendation.breakdown.mapArchetype: number`

- `apps/web/src/engine/scorer.ts` — Integrated all new intelligence
  - **Map Archetype Weight** (10%): `mapArchetypeScore * WEIGHTS.mapArchetype`
  - **Dynamic Buffie Tier**: Replaces static tier with live computation
  - **Enemy Comp Prediction** (slots 3-4): Punishes predicted enemy weaknesses
  - **Meta-Warping Bans**: +50% priority for WR>55% & PR>25% brawlers when enemy has 1st pick
  - Updated `WEIGHTS`: meta=0.22, counter=0.23, synergy=0.13, pickOrder=0.11, compBalance=0.09, personalization=0.07, trend=0.05, mapArchetype=0.10
  - Added `mapArchetype` to `breakdown`

- `apps/web/src/engine/scorer.test.ts` — Updated tests for new labels

## Key Features Delivered

| Feature | Implementation | Weight |
|---------|---------------|--------|
| Map Archetype Affinity | `mapArchetypeWeights.ts` + `map_traits.json` | 10% |
| Dynamic Buffie Tier | `dynamicBuffieTier.ts` (live WR/PR) | Integrated in meta |
| Enemy Comp Prediction | `enemyCompPredictor.ts` (slots 3-4) | Pick order |
| Meta-Warping Ban Detection | `recommendBans` (WR>55% & PR>25%) | Ban priority |

## Verification Checklist
- [x] `npm run typecheck` — 0 errors
- [x] `npm run test` — 92/92 tests pass
- [x] `npm run build` — succeeds (300 KB JS, 80 KB gzipped)
- [x] Pipeline modules import OK
- [x] All 69 maps have `archetypeAffinity`
- [x] Dynamic buffie tier works with fallback
- [x] Enemy comp prediction avoids recursion
- [x] Meta-warping bans flagged with 🚨

## Next Steps
Phase 5: Validation, Backtesting & Polish
- Automated backtest framework (`pipeline/backtest.py`)
- CI size gates for artifacts
- Accessibility/mobile UX polish
- Documentation updates