# Phase 2: Patch Awareness & Meta Freshness (COMPLETED)

## Objective
Make the system aware of Supercell balance patches and adapt scoring/decay within days instead of weeks.

## Files Created/Modified

### New Files
- `apps/web/public/data/patch-history.json` — Patch registry with version, date, notes, `changedBrawlers[]`

### Modified Files
- `pipeline/aggregator.py`
  - `POST_PATCH_HALF_LIFE_DAYS = 3.5` (vs 7.0 normal)
  - `POST_PATCH_WINDOW_DAYS = 14`
  - `is_post_patch()` — checks if battle within 14 days of patch
  - `decay_weight()` — uses accelerated half-life for post-patch matches
  - Loads `patch-history.json` relative to script location
  - Output snapshot adds: `patchVersion`, `postPatchMatches`, `changedBrawlers`
  - New CLI arg: `--patch-version`

- `apps/web/src/types/draft.ts` — Extended `MetaSnapshot` (optional for backward compat):
  ```typescript
  patchVersion?: string;        // e.g., "v58.182"
  postPatchMatches?: number;    // matches within 14 days of patch
  changedBrawlers?: number[];   // brawler IDs changed in latest patch
  ```

- `apps/web/src/engine/scorer.ts`
  - **Pick Patch Boost** (lines ~152-170):
    ```typescript
    if (isRecentPatch && changedBrawlers.includes(brawler.id)) {
      const dataConfidence = Math.min(postPatchMatches / 500, 1);
      patchBoost = 0.03 + dataConfidence * 0.05; // +3% to +8%
      reasons.push({ label: `Patch ${patchVersion} Changes`, impact: "POSITIVE", delta: patchBoost });
    }
    ```
    Added to `rawTotal` calculation.

  - **Ban Patch Awareness** (lines ~360-375):
    ```typescript
    if (isRecentPatch && changedBrawlers.has(s.brawlerId) && s.winRate > 0.52) {
      const dataConfidence = Math.min(postPatchMatches / 500, 1);
      patchBoost = dominance * 0.15 * dataConfidence; // up to 15% boost
    }
    ```

- `.github/workflows/daily-meta-sync.yml` — Passes `patch_version` input to aggregator

## How It Works
```
Supercell drops patch v58.182
  │
  ▼ You run workflow manually with: patch_version = "v58.182"
  │
  ▼ Crawler fetches fresh battles (includes post-patch matches)
  │
  ▼ Aggregator:
      • Loads patch-history.json → finds v58.182, 70 changed brawlers
      • Applies 3.5-day half-life to matches within 14 days of 2026-11-28
      • Stamps snapshot: patchVersion="v58.182", postPatchMatches=X, changedBrawlers=[...]
  │
  ▼ Scorer (client-side):
      • Picks: +3-8% boost for changed brawlers (scales with postPatchMatches)
      • Bans: +15% priority for strong (WR>52%) changed brawlers
  │
  ▼ Result: Meta adapts in days, not weeks
```

## Verification Checklist
- [x] `npm run typecheck` — 0 errors
- [x] `npm run test` — 92 tests pass
- [x] `npm run build` — succeeds
- [x] Pipeline imports OK
- [x] `patch-history.json` loads correctly (70 changed brawlers for v58.182)
- [x] Aggregator `--patch-version` argument works