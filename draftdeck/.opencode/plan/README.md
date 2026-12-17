# DraftDeck — Phase Plans Summary

## Overview
This directory contains detailed implementation plans for evolving DraftDeck from "MID" to meta-dominant drafting intelligence.

```
.opencode/plan/
├── README.md              # Master index with all phases
├── phase-1/               # ✅ COMPLETED - Automated Daily Pipeline
├── phase-2/               # ✅ COMPLETED - Patch Awareness & Meta Freshness
├── phase-3/               # ✅ COMPLETED - Meta Trend Signals
├── phase-4/               # ✅ COMPLETED - Advanced Draft Intelligence
└── phase-5/               # ✅ COMPLETED - Validation, Backtesting & Polish
```

## Phase Status

| Phase | Title | Status | Key Deliverable |
|-------|-------|--------|-----------------|
| 1 | Automated Daily Pipeline | ✅ **DONE** | GitHub Actions workflow, Supercell API crawler, daily meta-snapshot + model-weights commits |
| 2 | Patch Awareness | ✅ **DONE** | Patch history, accelerated post-patch decay, patch-recency boost in scorer/bans |
| 3 | Trend Signals | ✅ **DONE** | Week-over-week deltaWR/deltaPR, "Rising/Falling" badges, trend scoring component |
| 4 | Advanced Intelligence | ✅ **DONE** | Map archetype affinities, dynamic buffie tiers, enemy comp prediction, meta-warping bans |
| 5 | Validation & Polish | ✅ **DONE** | Automated backtest, CI size gates, accessibility, mobile UX |

## Quick Start for Build Agent

### Prerequisites
```bash
# Repository root
cd draftdeck

# Install deps
npm install
pip install -r pipeline/requirements.txt
```

### Verify Current State (All Phases Complete)
```bash
# TypeScript
cd apps/web && npm run typecheck && npm run test && npm run build

# Python pipeline
cd ../..
python -c "import pipeline.crawler, pipeline.aggregator, pipeline.train_model, pipeline.sync_catalog; print('OK')"

# Check patch history loads
python -c "
from pipeline.aggregator import load_patch_history, get_latest_patch
data = load_patch_history()
latest = get_latest_patch(data)
print(f'Latest: {latest[\"version\"]} ({latest[\"date\"]}) - {len(latest[\"changedBrawlers\"])} brawlers')
"
```

### Run Daily Pipeline Manually
```bash
# Requires SUPERCELL_API_TOKEN in env
export SUPERCELL_API_TOKEN="your_key"
python pipeline/crawler.py --max-players 300 --out pipeline/raw_matches/latest.jsonl
python pipeline/aggregator.py --input pipeline/raw_matches/latest.jsonl --output apps/web/public/data/meta-snapshot.json --patch-date 2026-11-28 --patch-version v58.182
python pipeline/train_model.py --input pipeline/raw_matches/latest.jsonl --output apps/web/public/data/model-weights.json --snapshot apps/web/public/data/meta-snapshot.json
python pipeline/sync_catalog.py
```

### Run Backtest (after daily pipeline runs)
```bash
# Requires real match data from crawler
python pipeline/backtest.py --input pipeline/raw_matches/latest.jsonl --snapshot apps/web/public/data/meta-snapshot.json --weights apps/web/public/data/model-weights.json --rank-tier HIGH
```

## Phase 1-5 Dependencies

| Phase | Depends On | Status |
|-------|------------|--------|
| 1 | — | ✅ Done |
| 2 | 1 | ✅ Done |
| 3 | 1, 2 | ✅ Done |
| 4 | 1, 2, 3 | ✅ Done |
| 5 | 1, 2, 3, 4 | ✅ Done |

## Key Architecture Principles (from AGENTS.md)

1. **Zero paid infrastructure** — Cloudflare Pages + Workers + GitHub Actions only
2. **Client-side scoring < 10ms** — All engine code in `apps/web/src/engine/` (pure TS, no React)
3. **Schema-first TypeScript** — Types in `apps/web/src/types/draft.ts` drive everything
4. **Deterministic, testable** — Every engine function pure, covered by Vitest
5. **Supercell Fan Content Policy** — Footer disclaimer on every page
6. **Secret hygiene** — `SUPERCELL_API_TOKEN` (GitHub Actions), `BRAWL_API_TOKEN` (Cloudflare Worker secrets) — NEVER in frontend

## Token Reference

| Token | Used By | API Endpoint | Scopes |
|-------|---------|--------------|--------|
| `SUPERCELL_API_TOKEN` | `pipeline/crawler.py` (GitHub Actions) | `https://api.brawlstars.com/v1` | `rankings`, `battlelog` |
| `BRAWL_API_TOKEN` | `apps/worker/src/index.ts` (Cloudflare Worker) | `https://bsproxy.royaleapi.dev/v1` | Proxy token from RoyaleAPI |

## Final Deliverables Summary

### Core Engine (`apps/web/src/engine/`)
- `scorer.ts` — Main recommendation engine with all weights
- `trendAnalyzer.ts` — Week-over-week trend detection
- `mapArchetypeWeights.ts` — Map-specific archetype affinities
- `dynamicBuffieTier.ts` — Live buffie tier computation
- `enemyCompPredictor.ts` — Enemy composition simulation
- `winProbability.ts` — Stage 2 model + heuristic fallback
- `battleGrader.ts` — Post-match grading
- `upgradeAdvisor.ts` — Upgrade priority recommendations
- `dailyPuzzle.ts` — Daily draft puzzles
- `urlState.ts` — Shareable draft URLs
- `playerProfile.ts` — Player roster/playstyle inference

### Pipeline (`pipeline/`)
- `crawler.py` — Official Supercell API crawler (15 req/sec)
- `aggregator.py` — 7-day half-life decay, patch-aware, trend detection
- `train_model.py` — L2 Logistic Regression + map offsets
- `sync_catalog.py` — BrawlAPI brawler/map sync
- `backtest.py` — Historical draft simulation

### Workflows (`.github/workflows/`)
- `daily-meta-sync.yml` — Daily 03:00 UTC + manual dispatch
- `backtest.yml` — Weekly Monday 04:00 UTC + manual dispatch

### Data Artifacts (`apps/web/public/data/`)
- `meta-snapshot.json` — < 500 KB gzipped (size-gated)
- `model-weights.json` — < 250 KB gzipped (size-gated)
- `patch-history.json` — Supercell balance patch tracking

### UI Components (`apps/web/src/components/`)
- `TrendBadge.tsx` / `TrendDot.tsx` — Trend visualization
- `BrawlerAvatar.tsx` — Portrait with fallback
- `WinProbabilityBar.tsx` — Live win probability
- `MapPreview.tsx` / `MapPreviewDrawer.tsx` — Map images
- `FooterDisclaimer.tsx` — Supercell Fan Content Policy

All phases complete! 🎉