"""Stage 2 ML Draft Model Trainer (Zero Runtime Server Cost).

Trains an L2-regularized Logistic Regression model predicting P(Team A wins | Map, Team A, Team B)
and exports tiny JSON weights (<250 KB) for client-side inference in TypeScript.

The model has two layers of brawler signal:
1. ``brawlerBias`` — a global strength coefficient learned by logistic regression.
2. ``mapBrawlerWeight`` — per-map offsets learned from observed map win rates versus the
   brawler's pooled win rate, shrunk toward zero when map samples are small.

If no training data is available (or ``--seed-only`` is passed), a deterministic seed is
built from ``meta-snapshot.json`` so the frontend can still use Stage 2 inference. The
TypeScript engine additionally falls back to a calibrated heuristic when the exported file
is absent, empty, or malformed.

Run once you have collected 50,000+ matches across your daily crawls.
"""
import argparse
import json
import math
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

MIN_MATCHES = 500
WINRATE_PRIOR = 25.0
MAP_SHRINK_PRIOR = 150.0
MAX_MAP_OFFSET = 0.75
MAX_SEED_BIAS = 0.6


def _clamp(value: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, value))


def _smoothed_win_rate(wins: float, games: float, prior: float = WINRATE_PRIOR) -> float:
    return (wins + 0.5 * prior) / (games + prior)


def _logit(probability: float) -> float:
    p = _clamp(probability, 1e-4, 1 - 1e-4)
    return math.log(p / (1 - p))


def _load_matches(input_jsonl: Path) -> list[dict]:
    matches: list[dict] = []
    with input_jsonl.open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            matches.append(json.loads(line))
    return matches


def _learn_map_offsets(matches: list[dict]) -> dict[str, dict[str, float]]:
    """Learns per-map brawler offsets from observed win rates.

    Each offset compares the brawler's Bayesian-smoothed win rate on a map to its pooled
    win rate across all maps, in log-odds space. Offsets are shrunk by sample size so a
    map with a handful of games cannot dominate the model.
    """
    map_brawler: dict[tuple[str, int], list[int]] = defaultdict(lambda: [0, 0])
    global_brawler: dict[int, list[int]] = defaultdict(lambda: [0, 0])

    for match in matches:
        map_id = str(int(match["mapId"]))
        team_a_won = match["winner"] == "A"

        for raw_id in match["teamA"]:
            brawler_id = int(raw_id)
            for bucket in (map_brawler[(map_id, brawler_id)], global_brawler[brawler_id]):
                bucket[1] += 1
                if team_a_won:
                    bucket[0] += 1

        for raw_id in match["teamB"]:
            brawler_id = int(raw_id)
            for bucket in (map_brawler[(map_id, brawler_id)], global_brawler[brawler_id]):
                bucket[1] += 1
                if not team_a_won:
                    bucket[0] += 1

    pooled_logit = {
        brawler_id: _logit(_smoothed_win_rate(wins, games))
        for brawler_id, (wins, games) in global_brawler.items()
    }

    map_weights: dict[str, dict[str, float]] = {}
    for (map_id, brawler_id), (wins, games) in map_brawler.items():
        if games < 20:
            continue

        map_logit = _logit(_smoothed_win_rate(wins, games))
        shrink = games / (games + MAP_SHRINK_PRIOR)
        offset = _clamp(
            (map_logit - pooled_logit[brawler_id]) * shrink,
            -MAX_MAP_OFFSET,
            MAX_MAP_OFFSET,
        )
        if abs(offset) < 0.0005:
            continue

        map_weights.setdefault(map_id, {})[str(brawler_id)] = round(offset, 5)

    return map_weights


def train_from_matches(matches: list[dict]) -> dict:
    # Imported lazily so `--seed-only` works without the ML dependency stack.
    import numpy as np
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import roc_auc_score
    from sklearn.model_selection import train_test_split

    brawler_ids = set()
    for match in matches:
        brawler_ids.update(int(x) for x in match["teamA"])
        brawler_ids.update(int(x) for x in match["teamB"])

    b_list = sorted(brawler_ids)
    b_idx = {b: i for i, b in enumerate(b_list)}
    n_b = len(b_list)

    # Feature vector: +1 for Team A brawlers, -1 for Team B brawlers.
    x = np.zeros((len(matches), n_b), dtype=np.float32)
    y = np.zeros(len(matches), dtype=np.int32)

    for row, match in enumerate(matches):
        for brawler_id in match["teamA"]:
            x[row, b_idx[int(brawler_id)]] += 1.0
        for brawler_id in match["teamB"]:
            x[row, b_idx[int(brawler_id)]] -= 1.0
        y[row] = 1 if match["winner"] == "A" else 0

    x_train, x_val, y_train, y_val = train_test_split(x, y, test_size=0.2, random_state=42)
    clf = LogisticRegression(C=0.5, max_iter=2000)
    clf.fit(x_train, y_train)

    if len(set(int(v) for v in y_val)) > 1:
        val_preds = clf.predict_proba(x_val)[:, 1]
        auc = roc_auc_score(y_val, val_preds)
        print(f"[ok] Validation ROC-AUC: {auc:.4f} on {len(y_val)} matches")
    else:
        print(f"[warn] Validation set has a single class ({len(y_val)} matches); skipping AUC")

    return {
        "schemaVersion": 1,
        "trainedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "embeddingDim": 0,
        "bias": round(float(clf.intercept_[0]), 5),
        "brawlerBias": {
            str(brawler_id): round(float(clf.coef_[0][b_idx[brawler_id]]), 5)
            for brawler_id in b_list
        },
        "mapBrawlerWeight": _learn_map_offsets(matches),
        "synergyEmbeddings": {},
        "counterAttackEmbeddings": {},
        "counterDefenseEmbeddings": {},
    }


def _snapshot_tier_entries(snapshot: dict) -> dict[str, list[dict]]:
    """Picks the best available rank-tier stats for each map (HIGH preferred)."""
    result: dict[str, list[dict]] = {}
    for map_id, tiers in snapshot.get("mapMeta", {}).items():
        for tier in ("HIGH", "MID", "LOW"):
            entries = tiers.get(tier) or []
            if entries:
                result[str(map_id)] = entries
                break
    return result


def build_seed_weights(snapshot_path: Path) -> dict:
    """Builds a deterministic Stage 2 seed from an aggregated meta snapshot."""
    snapshot = json.loads(snapshot_path.read_text(encoding="utf-8"))
    map_entries = _snapshot_tier_entries(snapshot)

    if not map_entries:
        raise RuntimeError(f"No map stats found in {snapshot_path}")

    pooled: dict[int, list[float]] = defaultdict(lambda: [0.0, 0.0])  # id -> [logit*games, games]
    per_map: dict[str, dict[int, tuple[float, int]]] = {}

    for map_id, entries in map_entries.items():
        per_map[map_id] = {}
        for entry in entries:
            brawler_id = int(entry["brawlerId"])
            games = max(int(entry.get("games", 0)), 1)
            logit = _logit(float(entry["winRate"]))
            per_map[map_id][brawler_id] = (logit, games)
            pooled[brawler_id][0] += logit * games
            pooled[brawler_id][1] += games

    pooled_logit = {
        brawler_id: _clamp(total / games, -MAX_SEED_BIAS, MAX_SEED_BIAS)
        for brawler_id, (total, games) in pooled.items()
        if games > 0
    }

    map_brawler_weight: dict[str, dict[str, float]] = {}
    for map_id, entries in per_map.items():
        map_weights: dict[str, float] = {}
        for brawler_id, (map_logit, games) in entries.items():
            shrink = games / (games + MAP_SHRINK_PRIOR)
            offset = _clamp(
                (map_logit - pooled_logit[brawler_id]) * shrink,
                -MAX_MAP_OFFSET,
                MAX_MAP_OFFSET,
            )
            if abs(offset) < 0.0005:
                continue
            map_weights[str(brawler_id)] = round(offset, 5)
        if map_weights:
            map_brawler_weight[map_id] = map_weights

    return {
        "schemaVersion": 1,
        "trainedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "embeddingDim": 0,
        "bias": 0.0,
        "brawlerBias": {
            str(brawler_id): round(value, 5)
            for brawler_id, value in sorted(pooled_logit.items())
        },
        "mapBrawlerWeight": map_brawler_weight,
        "synergyEmbeddings": {},
        "counterAttackEmbeddings": {},
        "counterDefenseEmbeddings": {},
    }


def write_weights(weights: dict, output_json: Path) -> None:
    output_json.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(weights, separators=(",", ":"))
    output_json.write_text(payload, encoding="utf-8")
    print(
        f"[ok] Exported {len(weights.get('brawlerBias', {}))} brawler biases and "
        f"{len(weights.get('mapBrawlerWeight', {}))} map offset tables -> {output_json} "
        f"({len(payload) / 1024:.1f} KB)"
    )


def train(
    input_jsonl: Path,
    output_json: Path,
    snapshot_path: Path,
    min_matches: int = MIN_MATCHES,
    seed_only: bool = False,
) -> None:
    if seed_only or not input_jsonl.exists():
        if not seed_only:
            print(f"[warn] Training data not found at {input_jsonl}; exporting seed instead")
        weights = build_seed_weights(snapshot_path)
        write_weights(weights, output_json)
        return

    matches = _load_matches(input_jsonl)
    if len(matches) < min_matches:
        print(
            f"[warn] Only {len(matches)} matches found (need {min_matches}); "
            "exporting seed instead"
        )
        weights = build_seed_weights(snapshot_path)
        write_weights(weights, output_json)
        return

    print(f"[ok] Training on {len(matches)} matches")
    weights = train_from_matches(matches)
    write_weights(weights, output_json)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, default=Path("pipeline/raw_matches/latest.jsonl"))
    parser.add_argument("--output", type=Path, default=Path("apps/web/public/data/model-weights.json"))
    parser.add_argument(
        "--snapshot",
        type=Path,
        default=Path("apps/web/public/data/meta-snapshot.json"),
        help="Meta snapshot used to build a seed when training data is unavailable.",
    )
    parser.add_argument(
        "--min-matches",
        type=int,
        default=MIN_MATCHES,
        help="Minimum matches required before training instead of exporting a seed.",
    )
    parser.add_argument(
        "--seed-only",
        action="store_true",
        help="Skip training and export a deterministic seed from the meta snapshot.",
    )
    args = parser.parse_args()
    train(args.input, args.output, args.snapshot, args.min_matches, args.seed_only)
