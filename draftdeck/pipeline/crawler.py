"""Polite daily Brawl Stars battlelog crawler via Official Supercell API.

Usage:
    export SUPERCELL_API_TOKEN="your_developer_key_here"
    python pipeline/crawler.py --max-players 250 --out pipeline/raw_matches/latest.jsonl

Required API key scopes: rankings, battlelog (player scope covers battlelog)
Get key at: https://developer.supercell.com/
"""
import argparse
import json
import os
import time
from collections import deque
from pathlib import Path
from urllib.parse import quote

import requests

API_BASE = "https://api.brawlstars.com/v1"
RANKED_MODES = {"gemGrab", "brawlBall", "heist", "bounty", "knockout", "hotZone"}

# Supercell API rate limit: 20 requests/second per IP
# We'"'"'ll pace at ~15 req/sec to be safe
REQUEST_DELAY = 0.067  # ~15 req/sec


def api_get(session: requests.Session, path: str):
    """GET with 429 retry and error handling."""
    resp = session.get(f"{API_BASE}{path}", timeout=15)
    if resp.status_code == 429:
        # Rate limited - respect Retry-After header or default to 2s
        retry_after = float(resp.headers.get("Retry-After", "2"))
        time.sleep(retry_after)
        resp = session.get(f"{API_BASE}{path}", timeout=15)
    resp.raise_for_status()
    return resp.json()


def normalize_tag(tag: str) -> str:
    """Normalize player tag: uppercase, strip #, replace O with 0."""
    tag = tag.upper().strip().replace("O", "0").lstrip("#")
    return tag


def format_tag_for_url(tag: str) -> str:
    """Format tag for Supercell API URL: #2Y8U9PJ8 -> %232Y8U9PJ8"""
    normalized = normalize_tag(tag)
    return f"%23{normalized}"


def fetch_seed_players(session: requests.Session, regions=("global", "US", "DE", "KR")) -> list[str]:
    """Fetch top players from rankings to seed the crawl."""
    tags: list[str] = []
    for region in regions:
        try:
            data = api_get(session, f"/rankings/{region}/players?limit=50")
            for item in data.get("items", []):
                if "tag" in item:
                    # Official API returns tags with # prefix (e.g., #2Y8U9PJ8)
                    tags.append(item["tag"])
        except Exception as exc:
            print(f"[warn] seed region {region} failed: {exc}")
    return tags


def extract_3v3_match(item: dict) -> dict | None:
    """Extract normalized 3v3 ranked match from battlelog item."""
    battle = item.get("battle", {})
    event = item.get("event", {})

    # Official API: mode is in battle.mode or event.mode
    mode = battle.get("mode") or event.get("mode")
    # Map ID is in event.id (map) or event.map
    map_id = event.get("id") or event.get("map")
    teams = battle.get("teams")
    result = battle.get("result")
    battle_time = item.get("battleTime") or battle.get("battleTime")

    if mode not in RANKED_MODES or not map_id or not isinstance(teams, list) or len(teams) != 2:
        return None
    if result not in ("victory", "defeat") or len(teams[0]) != 3 or len(teams[1]) != 3:
        return None

    # Deduplication key: battleTime + sorted player tags
    all_tags = sorted(p["tag"] for team in teams for p in team if "tag" in p)
    if len(all_tags) != 6:
        return None

    # Estimate rank tier proxy via average brawler power & trophies
    avg_power = sum(p.get("brawler", {}).get("power", 9) for t in teams for p in t) / 6.0
    avg_trophies = sum(p.get("brawler", {}).get("trophies", 0) for t in teams for p in t) / 6.0
    tier = "HIGH" if (avg_power >= 10.5 and avg_trophies >= 800) else ("MID" if avg_power >= 9.5 else "LOW")

    team_a = [p["brawler"]["id"] for p in teams[0]]
    team_b = [p["brawler"]["id"] for p in teams[1]]
    winner = "A" if result == "victory" else "B"

    return {
        "matchKey": f"{battle_time}|{'-'.join(all_tags)}",
        "battleTime": battle_time,
        "mapId": map_id,
        "mode": mode,
        "rankTier": tier,
        "teamA": team_a,
        "teamB": team_b,
        "winner": winner,
        "playerTags": all_tags,
    }


def crawl(max_players: int, out_path: Path):
    token = os.environ.get("SUPERCELL_API_TOKEN")
    if not token:
        raise RuntimeError("Missing SUPERCELL_API_TOKEN environment variable. Get one at https://developer.supercell.com/")

    session = requests.Session()
    session.headers.update({
        "Authorization": f"Bearer {token}",
        "Accept": "application/json",
        "User-Agent": "DraftDeck-crawler/1.0"
    })

    queue = deque(fetch_seed_players(session))
    visited_players: set[str] = set()
    seen_matches: set[str] = set()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    written = 0
    with out_path.open("w", encoding="utf-8") as fh:
        while queue and len(visited_players) < max_players:
            tag = queue.popleft()
            normalized_tag = normalize_tag(tag)
            if normalized_tag in visited_players:
                continue
            visited_players.add(normalized_tag)

            try:
                url_tag = format_tag_for_url(tag)
                log = api_get(session, f"/players/{url_tag}/battlelog")
            except Exception as exc:
                print(f"[warn] battlelog failed for {tag}: {exc}")
                continue

            for item in log.get("items", []):
                parsed = extract_3v3_match(item)
                if not parsed or parsed["matchKey"] in seen_matches:
                    continue
                seen_matches.add(parsed["matchKey"])
                for discovered_tag in parsed["playerTags"]:
                    norm_discovered = normalize_tag(discovered_tag)
                    if norm_discovered not in visited_players and len(queue) < max_players * 4:
                        queue.append(discovered_tag)
                fh.write(json.dumps(parsed) + "\n")
                written += 1

            time.sleep(REQUEST_DELAY)

    print(f"[ok] Crawled {len(visited_players)} players -> {written} unique 3v3 matches saved to {out_path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--max-players", type=int, default=250)
    parser.add_argument("--out", type=Path, default=Path("pipeline/raw_matches/latest.jsonl"))
    args = parser.parse_args()
    crawl(args.max_players, args.out)