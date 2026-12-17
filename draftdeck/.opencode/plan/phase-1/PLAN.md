# Phase 1: Automated Daily Pipeline (COMPLETED)

## Objective
Establish fully automated daily meta updates via GitHub Actions: crawl → aggregate → train → sync catalog → commit.

## Files Created/Modified

### New Files
- `.github/workflows/daily-meta-sync.yml` — Daily cron (03:00 UTC) + manual dispatch with `patch_version`/`force_retrain` inputs
- `apps/web/public/data/patch-history.json` — Patch tracking (created in Phase 2)

### Modified Files
- `pipeline/crawler.py` — Rewritten for Official Supercell API (`api.brawlstars.com/v1`)
  - Tag formatting: `#TAG` → `%23TAG`
  - 429 retry with `Retry-After` header
  - 15 req/sec pacing (`REQUEST_DELAY = 0.067`)
  - Env var: `SUPERCELL_API_TOKEN`
- `README.md` — Two-token setup documented:
  - `SUPERCELL_API_TOKEN` (crawler, needs rankings + battlelog scopes)
  - `BRAWL_API_TOKEN` (Cloudflare Worker, RoyaleAPI proxy)

## Pipeline Flow
```
crawler.py (300 players) 
  → raw_matches/latest.jsonl
  → aggregator.py (7-day half-life, Bayesian smoothing m=25)
  → meta-snapshot.json
  → train_model.py (LogReg + map offsets, seed fallback)
  → model-weights.json
  → sync_catalog.py (BrawlAPI brawlers/maps merge)
  → brawler_roles.json, map_traits.json
  → Git commit if changed
```

## Verification Checklist
- [x] `npm run typecheck` — 0 errors
- [x] `npm run test` — 92 tests pass
- [x] `npm run build` — succeeds
- [x] `meta-snapshot.json` < 500 KB gzipped (3.3 KB)
- [x] `model-weights.json` < 500 KB gzipped (0.9 KB)
- [x] Pipeline modules import without errors

## GitHub Actions Secrets Required
| Secret | Purpose | API |
|--------|---------|-----|
| `SUPERCELL_API_TOKEN` | Daily crawler | `api.brawlstars.com/v1` (scopes: rankings, battlelog) |
| `BRAWL_API_TOKEN` | Cloudflare Worker | `bsproxy.royaleapi.dev` |