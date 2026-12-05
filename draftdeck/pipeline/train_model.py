"""Stage 2 ML Draft Model Trainer (Zero Runtime Server Cost).

Trains an L2-regularized Logistic Regression model predicting P(Team A wins | Map, Team A, Team B)
and exports tiny JSON weights (<250 KB) for client-side inference in TypeScript.

Run once you have collected 50,000+ matches across your daily crawls.
"""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import train_test_split


def train(input_jsonl: Path, output_json: Path):
    matches = []
    brawler_ids = set()
    map_ids = set()

    with input_jsonl.open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            m = json.loads(line)
            matches.append(m)
            map_ids.add(int(m["mapId"]))
            brawler_ids.update(int(x) for x in m["teamA"])
            brawler_ids.update(int(x) for x in m["teamB"])

    if len(matches) < 500:
        raise RuntimeError(f"Need at least 500 matches to train; found {len(matches)}")

    b_list = sorted(brawler_ids)
    b_idx = {b: i for i, b in enumerate(b_list)}
    n_b = len(b_list)

    # Feature vector: +1 for Team A brawlers, -1 for Team B brawlers
    X = np.zeros((len(matches), n_b), dtype=np.float32)
    y = np.zeros(len(matches), dtype=np.int32)

    for row, m in enumerate(matches):
        for b in m["teamA"]:
            X[row, b_idx[int(b)]] += 1.0
        for b in m["teamB"]:
            X[row, b_idx[int(b)]] -= 1.0
        y[row] = 1 if m["winner"] == "A" else 0

    X_train, X_val, y_train, y_val = train_test_split(X, y, test_size=0.2, random_state=42)
    clf = LogisticRegression(C=0.5, max_iter=500)
    clf.fit(X_train, y_train)

    val_preds = clf.predict_proba(X_val)[:, 1]
    auc = roc_auc_score(y_val, val_preds)
    print(f"[ok] Validation ROC-AUC: {auc:.4f} on {len(y_val)} matches")

    weights = {
        "schemaVersion": 1,
        "trainedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "embeddingDim": 0,
        "bias": round(float(clf.intercept_[0]), 5),
        "brawlerBias": {str(b): round(float(clf.coef_[0][b_idx[b]]), 5) for b in b_list},
        "mapBrawlerWeight": {},
        "synergyEmbeddings": {},
        "counterAttackEmbeddings": {},
        "counterDefenseEmbeddings": {},
    }

    output_json.parent.mkdir(parents=True, exist_ok=True)
    output_json.write_text(json.dumps(weights, separators=(",", ":")), encoding="utf-8")
    print(f"[ok] Exported model weights -> {output_json}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, default=Path("pipeline/raw_matches/latest.jsonl"))
    parser.add_argument("--output", type=Path, default=Path("apps/web/public/data/model-weights.json"))
    args = parser.parse_args()
    train(args.input, args.output)
