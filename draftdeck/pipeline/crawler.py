"""Polite daily Brawl Stars battlelog crawler via RoyaleAPI proxy.

Usage:
    export BRAWL_API_TOKEN="your_jwt_here"
    python pipeline/crawler.py --max-players 250 --out pipeline/raw_matches/latest.jsonl
"""
import argparse
import json
import os
import time
from collections import deque
from pathlib import Path
from urllib.parse import quote

import requests

API_BASE = "https://bsproxy.royaleapi.dev/v1"
RANKED_MODES = {"gemGrab", "brawlBall", "heist", "bounty", "knockout", "hotZone"}


def api_get(session: requests.Session, path: str):
    resp = session.get(f"{API_BASE}{path}", timeout=15)
    if resp.status_code == 429:
        time.sleep(2.0)
        resp = session.get(f"{API_BASE}{path}", timeout=15)
    resp.raise_for_status()
    return resp.json()


def fetch_seed_players(session: requests.Session, regions=("global", "US", "DE", "KR")) -> list[str]:
    tags: list[str] = []
    for region in regions:
        try:
            data = api_get(session, f"/rankings/{region}/players?limit=50")
            for item in data.get("items", []):
                if "tag" in item:
                    tags.append(item["tag"])
        except Exception as exc:
            print(f"[warn] seed region {region} failed: {exc}")
    return tags


def extract_3v3_match(item: dict) -> dict | None:
    event = item.get("event", {})
    battle = item.get("battle", {})
    mode = battle.get("mode") or event.get("mode")
    map_id = event.get("id")
    teams = battle.get("teams")
    result = battle.get("result")

    if mode not in RANKED_MODES or not map_id or not isinstance(teams, list) or len(teams) != 2:
        return None
    if result not in ("victory", "defeat") or len(teams[0]) != 3 or len(teams[1]) != 3:
        return None

    # Deduplication key: battleTime + sorted player tags
    all_tags = sorted(p["tag"] for team in teams for p in team if "tag" in p)
    if len(all_tags) != 6:
        return None

    # Estimate rank tier proxy via average brawler power & trophyChange/trophies
    avg_power = sum(p.get("brawler", {}).get("power", 9) for t in teams for p in t) / 6.0
    avg_trophies = sum(p.get("brawler", {}).get("trophies", 0) for t in teams for p in t) / 6.0
    tier = "HIGH" if (avg_power >= 10.5 and avg_trophies >= 800) else ("MID" if avg_power >= 9.5 else "LOW")

    team_a = [p["brawler"]["id"] for p in teams[0]]
    team_b = [p["brawler"]["id"] for p in teams[1]]
    winner = "A" if result == "victory" else "B"

    return {
        "matchKey": f"{item.get('battleTime')}|{'-'.join(all_tags)}",
        "battleTime": item.get("battleTime"),
        "mapId": map_id,
        "mode": mode,
        "rankTier": tier,
        "teamA": team_a,
        "teamB": team_b,
        "winner": winner,
        "playerTags": all_tags,
    }


def crawl(max_players: int, out_path: Path):
    token = os.environ.get("BRAWL_API_TOKEN")
    if not token:
        raise RuntimeError("Missing BRAWL_API_TOKEN environment variable")

    session = requests.Session()
    session.headers.update({"Authorization": f"Bearer {token}", "Accept": "application/json"})

    queue = deque(fetch_seed_players(session))
    visited_players: set[str] = set()
    seen_matches: set[str] = set()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    written = 0
    with out_path.open("w", encoding="utf-8") as fh:
        while queue and len(visited_players) < max_players:
            tag = queue.popleft()
            if tag in visited_players:
                continue
            visited_players.add(tag)

            try:
                log = api_get(session, f"/players/{quote(tag)}/battlelog")
            except Exception as exc:
                print(f"[warn] battlelog failed for {tag}: {exc}")
                continue

            for item in log.get("items", []):
                parsed = extract_3v3_match(item)
                if not parsed or parsed["matchKey"] in seen_matches:
                    continue
                seen_matches.add(parsed["matchKey"])
                for discovered_tag in parsed["playerTags"]:
                    if discovered_tag not in visited_players and len(queue) < max_players * 4:
                        queue.append(discovered_tag)
                fh.write(json.dumps(parsed) + "\n")
                written += 1

            time.sleep(0.12)  # Polite pacing (~8 req/sec)

    print(f"[ok] Crawled {len(visited_players)} players -> {written} unique 3v3 matches saved to {out_path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--max-players", type=int, default=250)
    parser.add_argument("--out", type=Path, default=Path("pipeline/raw_matches/latest.jsonl"))
    args = parser.parse_args()
    crawl(args.max_players, args.out)
