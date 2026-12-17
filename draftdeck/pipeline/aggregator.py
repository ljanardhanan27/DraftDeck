"""Aggregates crawled JSONL matches into apps/web/public/data/meta-snapshot.json.

Applies:
1. Exponential time decay (half-life = 7 days, halved to 3.5 days for 14 days post-patch) so recent balance patches dominate quickly.
2. Bayesian smoothing (prior = 0.50 with strength m = 25 games) so small samples don'"'"'t hit 100% WR.
3. Trend detection: rolling 7-day vs 14-21 day windows for rising/falling signals.
"""
import argparse
import json
import math
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

HALF_LIFE_DAYS = 7.0
POST_PATCH_HALF_LIFE_DAYS = 3.5  # Accelerated decay for 14 days after patch
POST_PATCH_WINDOW_DAYS = 14
PRIOR_WEIGHT = 25.0

# Trend detection windows
TREND_RECENT_DAYS = 7      # 0-7 days ago
TREND_BASELINE_START = 14  # 14 days ago
TREND_BASELINE_END = 21    # 21 days ago
TREND_MIN_GAMES = 30       # Minimum games in each window to emit trend

# Resolve patch-history.json relative to this script'"'"'s directory
PATCH_HISTORY_PATH = Path(__file__).parent.parent / "apps" / "web" / "public" / "data" / "patch-history.json"


def parse_battle_time(raw: str) -> datetime:
    # Supercell format: 20261205T153000.000Z
    return datetime.strptime(raw[:15], "%Y%m%dT%H%M%S").replace(tzinfo=timezone.utc)


def load_patch_history() -> dict:
    if PATCH_HISTORY_PATH.exists():
        return json.loads(PATCH_HISTORY_PATH.read_text(encoding="utf-8"))
    return {"patches": []}


def get_latest_patch(patch_history: dict) -> dict | None:
    patches = patch_history.get("patches", [])
    if not patches:
        return None
    # Assume patches are sorted newest first, or find by date
    return max(patches, key=lambda p: p.get("date", ""))


def is_post_patch(battle_time: str, patch_date: str | None) -> bool:
    """Check if a battle occurred within POST_PATCH_WINDOW_DAYS after a patch."""
    if not patch_date:
        return False
    try:
        battle_dt = parse_battle_time(battle_time)
        patch_dt = datetime.strptime(patch_date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        delta_days = (battle_dt - patch_dt).total_seconds() / 86400.0
        return 0 <= delta_days <= POST_PATCH_WINDOW_DAYS
    except Exception:
        return False


def decay_weight(battle_time: str, now: datetime, patch_date: str | None = None) -> float:
    try:
        dt = parse_battle_time(battle_time)
        age_days = max(0.0, (now - dt).total_seconds() / 86400.0)

        # Use accelerated decay if battle is in post-patch window
        half_life = HALF_LIFE_DAYS
        if is_post_patch(battle_time, patch_date):
            half_life = POST_PATCH_HALF_LIFE_DAYS

        return math.exp(-math.log(2) * age_days / half_life)
    except Exception:
        return 1.0


def aggregate(input_jsonl: Path, output_json: Path, patch_date: str, patch_version: str | None = None):
    now = datetime.now(timezone.utc)

    # Load patch history for decay acceleration
    patch_history = load_patch_history()
    latest_patch = get_latest_patch(patch_history)
    effective_patch_date = latest_patch.get("date") if latest_patch else patch_date
    changed_brawlers = set(latest_patch.get("changedBrawlers", [])) if latest_patch else set()

    # mapId -> tier -> brawlerId -> [weightedWins, weightedGames, rawGames]
    map_stats = defaultdict(lambda: defaultdict(lambda: defaultdict(lambda: [0.0, 0.0, 0])))
    map_tier_totals = defaultdict(lambda: defaultdict(float))
    counters = defaultdict(lambda: [0.0, 0.0, 0])  # "a:b" -> [wWins, wGames, raw]
    synergies = defaultdict(lambda: [0.0, 0.0, 0])  # "min:max" -> [wWins, wGames, raw]

    total_matches = 0
    post_patch_matches = 0

    # Trend tracking: mid -> tier -> brawlerId -> [recent_wins, recent_games, baseline_wins, baseline_games, raw_recent, raw_baseline]
    trend_stats = defaultdict(lambda: defaultdict(lambda: defaultdict(lambda: [0.0, 0.0, 0.0, 0.0, 0, 0])))

    with input_jsonl.open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            m = json.loads(line)
            w = decay_weight(m.get("battleTime", ""), now, effective_patch_date)
            if is_post_patch(m.get("battleTime", ""), effective_patch_date):
                post_patch_matches += 1

            # Determine trend window for this match
            battle_time = m.get("battleTime", "")
            trend_window = "none"
            try:
                battle_dt = parse_battle_time(battle_time)
                age_days = (now - battle_dt).total_seconds() / 86400.0
                if age_days <= TREND_RECENT_DAYS:
                    trend_window = "recent"
                elif TREND_BASELINE_START <= age_days <= TREND_BASELINE_END:
                    trend_window = "baseline"
            except Exception:
                pass

            mid = str(m["mapId"])
            tier = m.get("rankTier", "MID")
            team_a = m["teamA"]
            team_b = m["teamB"]
            a_won = m["winner"] == "A"
            total_matches += 1
            map_tier_totals[mid][tier] += w * 6.0

            for b_id in team_a:
                rec = map_stats[mid][tier][b_id]
                rec[0] += w if a_won else 0.0
                rec[1] += w
                rec[2] += 1
                # Trend tracking
                trend_rec = trend_stats[mid][tier][b_id]
                if trend_window == "recent":
                    trend_rec[0] += w if a_won else 0.0
                    trend_rec[1] += w
                    trend_rec[4] += 1
                elif trend_window == "baseline":
                    trend_rec[2] += w if a_won else 0.0
                    trend_rec[3] += w
                    trend_rec[5] += 1

            for b_id in team_b:
                rec = map_stats[mid][tier][b_id]
                rec[0] += w if not a_won else 0.0
                rec[1] += w
                rec[2] += 1
                # Trend tracking
                trend_rec = trend_stats[mid][tier][b_id]
                if trend_window == "recent":
                    trend_rec[0] += w if not a_won else 0.0
                    trend_rec[1] += w
                    trend_rec[4] += 1
                elif trend_window == "baseline":
                    trend_rec[2] += w if not a_won else 0.0
                    trend_rec[3] += w
                    trend_rec[5] += 1

            # Head-to-head counters
            for a in team_a:
                for b in team_b:
                    if a == b:
                        continue
                    c_ab = counters[f"{a}:{b}"]
                    c_ab[0] += w if a_won else 0.0
                    c_ab[1] += w
                    c_ab[2] += 1

                    c_ba = counters[f"{b}:{a}"]
                    c_ba[0] += w if not a_won else 0.0
                    c_ba[1] += w
                    c_ba[2] += 1

            # Team synergies
            for team, won in ((team_a, a_won), (team_b, not a_won)):
                for i in range(len(team)):
                    for j in range(i + 1, len(team)):
                        lo, hi = sorted((team[i], team[j]))
                        s = synergies[f"{lo}:{hi}"]
                        s[0] += w if won else 0.0
                        s[1] += w
                        s[2] += 1

    # Format final compact JSON
    formatted_map_meta = {}
    for mid, tiers in map_stats.items():
        formatted_map_meta[mid] = {}
        for tier in ("HIGH", "MID", "LOW"):
            entries = []
            denom = max(map_tier_totals[mid][tier], 1.0)
            for b_id, (w_wins, w_games, raw_games) in tiers[tier].items():
                smoothed_wr = (w_wins + 0.5 * PRIOR_WEIGHT) / (w_games + PRIOR_WEIGHT)
                entries.append({
                    "brawlerId": int(b_id),
                    "winRate": round(smoothed_wr, 4),
                    "pickRate": round((w_games / denom) * 6.0, 4),
                    "games": int(raw_games),
                })
            entries.sort(key=lambda x: x["winRate"], reverse=True)
            formatted_map_meta[mid][tier] = entries

    formatted_counters = {
        k: {
            "delta": round(((w_wins + 0.5 * PRIOR_WEIGHT) / (w_games + PRIOR_WEIGHT)) - 0.5, 4),
            "games": int(raw_games),
        }
        for k, (w_wins, w_games, raw_games) in counters.items()
        if raw_games >= 30
    }

    formatted_synergies = {
        k: {
            "delta": round(((w_wins + 0.5 * PRIOR_WEIGHT) / (w_games + PRIOR_WEIGHT)) - 0.5, 4),
            "games": int(raw_games),
        }
        for k, (w_wins, w_games, raw_games) in synergies.items()
        if raw_games >= 25
    }

    # Trend detection: compute delta WR/PR between recent (0-7d) and baseline (14-21d) windows
    formatted_trends = {}
    for mid, tiers in trend_stats.items():
        formatted_trends[mid] = {}
        for tier in ("HIGH", "MID", "LOW"):
            tier_trends = {}
            tier_data = tiers.get(tier, {})
            for b_id, (rwins, rgames, bwins, bgames, rraw, braw) in tier_data.items():
                # Require minimum games in both windows
                if rraw < TREND_MIN_GAMES or braw < TREND_MIN_GAMES:
                    continue
                # Bayesian smoothed win rates for each window
                recent_wr = (rwins + 0.5 * PRIOR_WEIGHT) / (rgames + PRIOR_WEIGHT)
                baseline_wr = (bwins + 0.5 * PRIOR_WEIGHT) / (bgames + PRIOR_WEIGHT)
                # Pick rates (relative to total games in window)
                # For pick rate we need total picks per window - approximate via weighted games
                recent_pr = rgames / max(sum(t[1] for t in tier_data.values()), 1.0) * 6.0
                baseline_pr = bgames / max(sum(t[3] for t in tier_data.values()), 1.0) * 6.0
                delta_wr = recent_wr - baseline_wr
                delta_pr = recent_pr - baseline_pr
                # Only include if there's a meaningful change
                if abs(delta_wr) < 0.005 and abs(delta_pr) < 0.005:
                    continue
                tier_trends[int(b_id)] = {
                    "deltaWR": round(delta_wr, 4),
                    "deltaPR": round(delta_pr, 4),
                    "gamesDelta": rraw - braw,
                    "recentGames": rraw,
                    "baselineGames": braw,
                    "recentWR": round(recent_wr, 4),
                    "baselineWR": round(baseline_wr, 4),
                    "recentPR": round(recent_pr, 4),
                    "baselinePR": round(baseline_pr, 4),
                }
            if tier_trends:
                formatted_trends[mid][tier] = tier_trends

    snapshot = {
        "schemaVersion": 1,
        "generatedAt": now.isoformat().replace("+00:00", "Z"),
        "patchDate": patch_date,
        "patchVersion": patch_version or (latest_patch.get("version") if latest_patch else "unknown"),
        "totalMatchesAnalyzed": total_matches,
        "postPatchMatches": post_patch_matches,
        "changedBrawlers": sorted(list(changed_brawlers)),
        "mapMeta": formatted_map_meta,
        "counters": formatted_counters,
        "synergies": formatted_synergies,
        "trends": formatted_trends,
    }

    output_json.parent.mkdir(parents=True, exist_ok=True)
    output_json.write_text(json.dumps(snapshot, separators=(",", ":")), encoding="utf-8")
    print(f"[ok] Aggregated {total_matches} matches ({post_patch_matches} post-patch) -> {output_json} ({output_json.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, default=Path("pipeline/raw_matches/latest.jsonl"))
    parser.add_argument("--output", type=Path, default=Path("apps/web/public/data/meta-snapshot.json"))
    parser.add_argument("--patch-date", type=str, default="2026-11-28")
    parser.add_argument("--patch-version", type=str, default=None, help="Supercell patch version (e.g., v58.182)")
    args = parser.parse_args()
    aggregate(args.input, args.output, args.patch_date, args.patch_version)