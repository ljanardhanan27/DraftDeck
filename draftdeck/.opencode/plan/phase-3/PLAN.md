# Phase 3: Meta Trend Signals (Rising/Falling Detection) — COMPLETED

## Objective
Detect week-over-week meta shifts (rising/falling win rates & pick rates) and surface "Trending" badges in recommendations.

## Files Created/Modified

### New Files
- `apps/web/src/engine/trendAnalyzer.ts` — Pure TS utility for trend computation (no React, deterministic)
  - `TrendTag` type: `RISING_WR` | `RISING_PR` | `FALLING_WR` | `FALLING_PR` | `META_DEFINING` | `STABLE`
  - `TrendSignal` interface with brawlerId, trend, magnitude, deltaWR, deltaPR
  - `classifyTrend()` — Classifies based on deltaWR, deltaPR, recent games
  - `computeMagnitude()` — 0-1 confidence from sample sizes + delta magnitude
  - `getTrendReasonTag()` — Returns ReasonTag for UI display
  - `computeTrendSignals()` — Returns all signals for current map/tier, sorted by magnitude
  - `getBrawlerTrend()` — Gets trend for specific brawler

- `apps/web/src/components/TrendBadge.tsx` — UI components for trend display
  - `TrendBadge` — Full badge with icon, label, color coding
  - `TrendDot` — Compact dot indicator for tight spaces

### Modified Files
- `pipeline/aggregator.py`
  - Added trend tracking windows: `TREND_RECENT_DAYS=7`, `TREND_BASELINE_START=14`, `TREND_BASELINE_END=21`, `TREND_MIN_GAMES=30`
  - During match processing, tracks wins/games per brawler in recent (0-7d) and baseline (14-21d) windows
  - Computes Bayesian-smoothed WR/PR for each window
  - Calculates `deltaWR = recentWR - baselineWR`, `deltaPR = recentPR - baselinePR`
  - Emits trends only when both windows have ≥30 games and |delta| ≥ 0.005
  - Output `trends` field in meta-snapshot.json:
    ```json
    "trends": {
      "15000005": {
        "HIGH": {
          16000015: {
            "deltaWR": 0.023,
            "deltaPR": 0.015,
            "gamesDelta": 120,
            "recentGames": 350,
            "baselineGames": 230,
            "recentWR": 0.623,
            "baselineWR": 0.600,
            "recentPR": 0.185,
            "baselinePR": 0.170
          }
        }
      }
    }
    ```

- `apps/web/src/types/draft.ts`
  - Added `BrawlerTrend` interface
  - Extended `MetaSnapshot` with optional `trends` field
  - Added `trend` to `Recommendation.breakdown`

- `apps/web/src/engine/scorer.ts`
  - Added `trend: 0.05` to `WEIGHTS` (reduced `meta` to 0.25)
  - In `recommendPicks()`: calls `getBrawlerTrend()`, computes `trendScore` (0.2-0.9)
  - Adds trend `ReasonTag` via `getTrendReasonTag()`
  - Includes `trendScore * WEIGHTS.trend` in `rawTotal`
  - Adds `trend` to `breakdown` output

- `apps/web/src/engine/scorer.test.ts` — Updated tests for new labels

## Trend Classification Logic
| Condition | Tag | Description |
|-----------|-----|-------------|
| `recentWR ≥ 55%` AND `recentPR ≥ 20%` AND `recentGames ≥ 50` | `META_DEFINING` | Dominant pick regardless of trend |
| `deltaWR ≥ 3%` AND `recentGames ≥ 50` | `RISING_WR` | Win rate climbing significantly |
| `deltaPR ≥ 5%` AND `recentGames ≥ 50` | `RISING_PR` | Pick rate surging (meta adoption) |
| `deltaWR ≤ -3%` AND `recentGames ≥ 50` | `FALLING_WR` | Win rate declining |
| `deltaPR ≤ -5%` AND `recentGames ≥ 50` | `FALLING_PR` | Pick rate dropping |
| else | `STABLE` | No significant trend |

## Verification Checklist
- [x] `npm run typecheck` — 0 errors
- [x] `npm run test` — 92 tests pass
- [x] `npm run build` — succeeds
- [x] Pipeline modules import OK
- [x] Trend types integrated into MetaSnapshot
- [x] Trend scoring component in scorer.ts
- [x] TrendBadge UI components ready for integration

## Next Steps for UI Integration
The `TrendBadge` and `TrendDot` components are ready to be used in:
- Brawler recommendation cards (in `BrawlerAvatar.tsx` or recommendation list)
- Draft coach summary
- Ban recommendation list

Example usage:
```tsx
import { TrendBadge, TrendDot } from './components/TrendBadge';
import { getBrawlerTrend } from './engine/trendAnalyzer';

const trend = getBrawlerTrend(snapshot, mapId, rankTier, brawlerId);
if (trend) {
  <TrendBadge trend={trend.trend} />
}
```

## Estimated Effort (Actual)
- Pipeline changes: ~2 hours ✅
- TypeScript engine: ~3 hours ✅
- UI components: ~1 hour ✅
- Testing: ~1 hour ✅
**Total: ~7 hours** (vs 8 estimated)