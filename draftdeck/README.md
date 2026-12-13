# DraftDeck — Open-Source Brawl Drafting Agent

A **$0/month**, mobile-first Progressive Web App (PWA) that recommends optimal Ranked bans, picks, lanes, and counter-picks—powered by official Brawl Stars battlelog data and pure client-side scoring (zero paid AI APIs).

## Quick Start (Local Development)

### Prerequisites
- **Node.js 20+** (`node -v`)
- **Python 3.11+** (only needed for the `pipeline/` data crawler & ML trainer)
- **OpenCode** (or your preferred coding agent)

### 1. Install & Verify the Baseline
```bash
npm install
npm run typecheck
npm run test
npm run dev
```
Open the URL printed by Vite (usually `http://localhost:5173`). You already have a working single-screen Draft Board with 24 Ranked brawlers, 8 iconic Ranked maps, live ban/pick scoring, and Brawlify portraits!

### 2. Wire Up Live `#PlayerTag` Lookups (Free)
1. Create a free developer key at [developer.brawlstars.com](https://developer.brawlstars.com/) with **rankings** + **battlelog** (player) scopes.
2. Deploy the Cloudflare Worker (uses RoyaleAPI proxy for live player lookups):
   ```bash
   cd apps/worker
   npx wrangler login
   npx wrangler secret put BRAWL_API_TOKEN
   npx wrangler deploy
   ```
3. Set `VITE_WORKER_URL` in Cloudflare Pages environment variables to your deployed Worker URL (e.g., `https://draftdeck-worker.<your-subdomain>.workers.dev`).

### 3. Enable Daily Auto-Meta Updates (Free via GitHub Actions)
**Requires a second token** — the daily crawler uses the **official Supercell API** directly (not the proxy).

1. Push this repo to a **public GitHub repository**.
2. Go to **Settings -> Secrets and variables -> Actions** and add **two secrets**:
   - `SUPERCELL_API_TOKEN` — your Supercell developer key (scopes: rankings, battlelog) — **for the daily crawler**
   - `BRAWL_API_TOKEN` — your Supercell developer key — **for the Cloudflare Worker** (can be the same key)
3. The workflow `.github/workflows/daily-meta-sync.yml` runs daily at 03:00 UTC (or manually via "Run workflow").

---

## Starter Prompts for OpenCode (Practice Good Vibe Coding!)

Always follow the **2-Turn Rule**: ask OpenCode to **plan first**, review the plan, then tell it to **implement + run tests**.

1. **Sync Full Roster & Maps from BrawlAPI:**
   > Read `AGENTS.md` and `apps/web/src/types/draft.ts`. Write a Node or Python helper script in `pipeline/sync_catalog.py` that fetches all current brawlers and active maps from `https://api.brawlapi.com/v1/brawlers` and `https://api.brawlapi.com/v1/maps`, merges them cleanly with our curated roles in `brawler_roles.json` without overwriting hand-tuned values, and prints any newly added brawlers that need role tags. Propose a plan first.

2. **Add Live `#PlayerTag` Modal & Roster Filtering:**
   > Read `AGENTS.md`, `apps/worker/src/index.ts`, and `apps/web/src/App.tsx`. Plan a clean `usePlayerProfile` hook and `PlayerTagModal` component that fetches `/api/player/:tag`, caches it in `localStorage` for 10 minutes, infers the player's top 2 playstyles from their highest-trophy brawlers, and wires the Power Level filter into `recommendPicks`. Do not modify `scorer.ts`.

3. **Add Shareable Draft URLs & Keyboard Shortcuts:**
   > Read `AGENTS.md` and `apps/web/src/App.tsx`. Plan how to encode/decode `DraftState` in URL query parameters (`?m=...&fp=B&bb=...&rb=...&bp=...&rp=...`) and add fast desktop keyboard search (`/` to focus search, `Enter` to lock top match). Include Vitest unit tests for URL serialization.

---

*This material is unofficial and is not endorsed by Supercell. For more information see Supercell's Fan Content Policy: www.supercell.com/fan-content-policy.*
