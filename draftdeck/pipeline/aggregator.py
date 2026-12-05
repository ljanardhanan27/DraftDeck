"""Aggregates crawled JSONL matches into apps/web/public/data/meta-snapshot.json.

Applies:
1. Exponential time decay (half-life = 7 days) so recent balance patches dominate quickly.
2. Bayesian smoothing (prior = 0.50 with strength m = 25 games) so small samples don't hit 100% WR.
"""
import argparse
import json
import math
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

HALF_LIFE_DAYS = 7.0
PRIOR_WEIGHT = 25.0


def parse_battle_time(raw: str) -> datetime:
    # Supercell format: 20261205T153000.000Z
    return datetime.strptime(raw[:15], "%Y%m%dT%H%M%S").replace(tzinfo=timezone.utc)


def decay_weight(battle_time: str, now: datetime) -> float:
    try:
        dt = parse_battle_time(battle_time)
        age_days = max(0.0, (now - dt).total_seconds() / 86400.0)
        return math.exp(-math.log(2) * age_days / HALF_LIFE_DAYS)
    except Exception:
        return 1.0


def aggregate(input_jsonl: Path, output_json: Path, patch_date: str):
    now = datetime.now(timezone.utc)

    # mapId -> tier -> brawlerId -> [weightedWins, weightedGames, rawGames]
    map_stats = defaultdict(lambda: defaultdict(lambda: defaultdict(lambda: [0.0, 0.0, 0])))
    map_tier_totals = defaultdict(lambda: defaultdict(float))
    counters = defaultdict(lambda: [0.0, 0.0, 0])  # "a:b" -> [wWins, wGames, raw]
    synergies = defaultdict(lambda: [0.0, 0.0, 0])  # "min:max" -> [wWins, wGames, raw]

    total_matches = 0
    with input_jsonl.open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            m = json.loads(line)
            w = decay_weight(m.get("battleTime", ""), now)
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

            for b_id in team_b:
                rec = map_stats[mid][tier][b_id]
                rec[0] += w if not a_won else 0.0
                rec[1] += w
                rec[2] += 1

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

    snapshot = {
        "schemaVersion": 1,
        "generatedAt": now.isoformat().replace("+00:00", "Z"),
        "patchDate": patch_date,
        "totalMatchesAnalyzed": total_matches,
        "mapMeta": formatted_map_meta,
        "counters": formatted_counters,
        "synergies": formatted_synergies,
    }

    output_json.parent.mkdir(parents=True, exist_ok=True)
    output_json.write_text(json.dumps(snapshot, separators=(",", ":")), encoding="utf-8")
    print(f"[ok] Aggregated {total_matches} matches -> {output_json} ({output_json.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, default=Path("pipeline/raw_matches/latest.jsonl"))
    parser.add_argument("--output", type=Path, default=Path("apps/web/public/data/meta-snapshot.json"))
    parser.add_argument("--patch-date", type=str, default="2026-11-28")
    args = parser.parse_args()
    aggregate(args.input, args.output, args.patch_date)
