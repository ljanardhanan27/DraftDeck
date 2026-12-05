# AGENTS.md — DraftDeck (Brawl Drafting Agent)

## 1. Project Mission & Non-Negotiable Constraints
DraftDeck is an open-source, mobile-first Progressive Web App (PWA) that helps Brawl Stars players draft optimal bans and picks in Ranked (1-2-2-1 snake draft) and Esports modes.

### Hard Constraints (NEVER VIOLATE)
1. **Zero Dollar Budget ($0/month forever):**
   - Frontend: Static Vite + React + TypeScript + Tailwind CSS hosted on **Cloudflare Pages** (unlimited static bandwidth).
   - Live API Proxy: **Cloudflare Workers** (free tier: 100k req/day) routing through RoyaleAPI proxy (`https://bsproxy.royaleapi.dev/v1`).
   - Data Pipeline & ML: Python scripts executed via **GitHub Actions** on public repo free minutes.
   - **NO paid databases, NO paid LLM APIs, NO server-side compute for draft scoring.** All draft calculations MUST run client-side in the browser in `<10ms`.
2. **Supercell Fan Content Policy Compliance:**
   - Every page MUST render the official footer disclaimer (`FooterDisclaimer.tsx`):
     *"This material is unofficial and is not endorsed by Supercell. For more information see Supercell's Fan Content Policy: www.supercell.com/fan-content-policy."*
   - NEVER include `brawlstars` or `supercell` in domain names, npm package scopes, or branding.
   - NEVER add paywalls, subscriptions, or client-hooking/automation bots.
3. **Secret Hygiene:**
   - NEVER place `BRAWL_API_TOKEN` in frontend code, `.env` files committed to git, or `VITE_*` variables. It belongs exclusively in Cloudflare Worker Secrets and GitHub Actions Secrets.

---

## 2. Repository Blueprint
```text
draftdeck/
├── AGENTS.md                        # Source of truth for AI coding agents
├── README.md                        # Setup, deployment & OpenCode workflow guide
├── package.json                     # npm workspaces & root scripts
├── apps/
│   ├── web/                         # Vite + React + TS + Tailwind PWA
│   │   ├── public/data/             # Auto-updated meta-snapshot.json & model-weights.json
│   │   └── src/
│   │       ├── types/draft.ts       # Canonical TypeScript schemas (schema-first!)
│   │       ├── engine/              # Pure TS drafting engine + ML inference (ZERO React imports)
│   │       ├── data/                # Static curated fallbacks (brawler_roles.json, map_traits.json)
│   │       ├── components/          # UI components (BrawlerAvatar, FooterDisclaimer, etc.)
│   │       └── App.tsx              # Single-screen Draft Board
│   └── worker/                      # Cloudflare Worker (/api/player/:tag + 5-min edge cache)
│       ├── wrangler.toml
│       └── src/index.ts
├── pipeline/                        # Python ETL & ML training (GitHub Actions)
│   ├── crawler.py                   # Polite BFS battlelog crawler via RoyaleAPI proxy
│   ├── aggregator.py                # Exponential time decay + Bayesian smoothing -> meta-snapshot.json
│   └── train_model.py               # Stage 2 L2 Logistic Regression / pairwise baseline -> model-weights.json
└── .github/workflows/
    └── daily-meta-sync.yml          # Daily cron: crawl -> aggregate -> commit static JSON
```

---

## 3. Architecture & Coding Guardrails
- **Strict Separation of Concerns:** `apps/web/src/engine/` MUST remain 100% pure TypeScript with zero React, DOM, or `fetch()` calls. Every engine function must be deterministic (same input = exact same output) and covered by Vitest unit tests.
- **TypeScript Strictness:** `strict: true`, `noUncheckedIndexedAccess: true`. Never use `any`.
- **Assets:** Always pull portraits and maps from Brawlify CDN using official Supercell numeric IDs:
  - Brawler icon: `https://cdn.brawlify.com/brawlers/borders/{brawlerId}.png`
  - Map image: `https://cdn.brawlify.com/maps/regular/{mapId}.png`
  - Mode icon: `https://cdn.brawlify.com/game-modes/regular/{modeId}.png`
  - Always attach an `onError` fallback so brand-new brawlers never break the UI.
- **UI Speed Budget:** In-game pick timers are 15–20 seconds. Every user action (searching a brawler, locking a pick, switching maps) must resolve in 1–2 taps or `<3` keystrokes.
- **Input Sanitization:** Player tags MUST match `/^[0289PYLQGRJCUV]{3,12}$/` after uppercasing, stripping `#`, and replacing `O` with `0`.

---

## 4. Competitive Drafting Mechanics & Heuristics
### Snake Draft Sequence (1-2-2-1)
- **Ban Phase:** 6 blind bans (3 Blue, 3 Red). Both teams MAY ban the same brawler (cross-team duplicate bans are valid in Ranked).
- **Pick Phase:** If `firstPickTeam === 'BLUE'`, order is `[BLUE, RED, RED, BLUE, BLUE, RED]`. Otherwise `[RED, BLUE, BLUE, RED, RED, BLUE]`.
- No brawler may be picked twice or picked if banned by either team.

### Scoring Formula (Stage 1 Heuristic Engine)
Candidate brawler score is a weighted sum normalized to `0–100` (with explainable `ReasonTag[]`):
1. **Map & Rank Meta (`w = 0.30`):** Bayesian-smoothed win rate + pick rate bonus on the selected map and rank tier (`LOW`, `MID`, `HIGH`).
2. **Counter Matchups (`w = 0.25`):** Mean win-rate delta vs. already-picked enemies. Falls back to `Archetype -> Archetype` counter rules when empirical sample size `< 30` games.
3. **Team Synergy (`w = 0.15`):** Mean win-rate delta with already-picked allies.
4. **Pick-Order Safety (`w = 0.12`):**
   - Slots 1–2 (Early): Penalize high-counter-vulnerability brawlers (throwers, pure tanks, melee assassins) unless their top counters are banned. Reward safe, flexible blind picks.
   - Slot 6 (Last Pick): Remove vulnerability penalty! Boost unpunished specialists when the enemy lacks answers (e.g., no knockback/stun/high burst vs. Assassin/Tank; no wallbreak vs. Thrower on high-wall maps).
5. **Comp Role & Lane Balance (`w = 0.10`):**
   - Penalize 2 pure `MID` brawlers or 2 `THROWER`s on the same team.
   - Boost bush scouting/vision on maps with `bushDensity >= 4` when allies lack scouting.
6. **Player Personalization (`w = 0.08`):**
   - When a `#PlayerTag` profile is loaded, dim or hide brawlers below `minPowerLevel` (default 11, toggleable to 9/10).
   - Boost matching playstyles (`AGGRO`, `CONTROL`, `POKE`, `BURST`, `SUPPORT`) and penalize high `skillFloor` (4–5) brawlers when `rankTier === 'LOW'`.

### Ban Phase Heuristics
- **Your team has 1st Pick:** Penalize banning the #1 S-tier map carry so your team can snatch it on Pick 1; instead prioritize banning #2/#3 power picks or top counters to your intended 1st pick.
- **Enemy team has 1st Pick:** Prioritize banning the highest `(WinRate - 0.50) * sqrt(PickRate)` map-warping carries so the enemy cannot first-pick them.

---

## 5. Verification & Testing Expectations
Before marking any task complete, agents MUST run and pass:
1. `npm run typecheck` (zero TypeScript errors across `apps/web` and `apps/worker`).
2. `npm run test` (Vitest suite covering snake order, duplicate bans, last-pick safety flip, counter fallback, and player power-level filtering).
3. `npm run build` (clean static Vite bundle with `meta-snapshot.json` under `500 KB` gzipped).
