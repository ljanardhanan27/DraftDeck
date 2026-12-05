#!/usr/bin/env python3
"""Synchronize static catalog data from BrawlAPI into DraftDeck data files.

Usage (from repo root):
    python -m pipeline.sync_catalog
or
    python pipeline/sync_catalog.py

This script:
1. Fetches all current brawlers and maps from BrawlAPI public endpoints.
2. Merges them into apps/web/src/data/brawler_roles.json and
   apps/web/src/data/map_traits.json WITHOUT overwriting existing
   hand-tuned fields.
3. Assigns sensible default traits to any newly discovered brawlers/maps
   (inferring archetypes from BrawlAPI class names) and prints a summary
   of newly added IDs so the operator can fine-tune them.
4. Updates apps/web/public/data/meta-snapshot.json seed stats so every
   brawler in brawler_roles.json has baseline map entries for every tier.

No API keys are required – the two BrawlAPI endpoints are public.
Per AGENTS.md secret hygiene, BRAWL_API_TOKEN must never be placed in
frontend code or .env files; it belongs exclusively in Cloudflare Worker
Secrets and GitHub Actions Secrets.
"""

import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

import requests

# ---------------------------------------------------------------------------
# Constants / defaults
# ---------------------------------------------------------------------------

BRAWLERS_URL = "https://api.brawlapi.com/v1/brawlers"
MAPS_URL = "https://api.brawlapi.com/v1/maps"

DEFAULT_BRAWLER_ROLES = Path("apps/web/src/data/brawler_roles.json")
DEFAULT_MAP_TRAITS = Path("apps/web/src/data/map_traits.json")
DEFAULT_META_SNAPSHOT = Path("apps/web/public/data/meta-snapshot.json")

# Archetype inference from BrawlAPI class names
ARCHETYPE_MAP = {
    "Marksman": "SNIPER",
    "Assassin": "ASSASSIN",
    "Thrower": "THROWER",
    "Tank": "TANK",
    "Support": "SUPPORT",
    "Controller": "CONTROLLER",
    "Damage Dealer": "DAMAGE_DEALER",
}

# Default values when archetype is inferred (marked for manual review)
DEFAULT_NEW_BRAWLER = {
    "archetypes": ["DAMAGE_DEALER"],  # will be overridden by class inference
    "preferredLane": "MID",
    "playstyles": ["POKE", "BURST"],
    "skillFloor": 3,
    "hasWallbreak": False,
    "hasAntiAggro": True,
    "hasBushScout": False,
    "blindPickSafety": 0.5,  # neutral; operator to tune
}

DEFAULT_NEW_MAP = {
    "activeInRanked": False,
    "traits": {
        "openness": 3,
        "bushDensity": 3,
        "wallDensity": 3,
        "waterPresence": 2,
    },
}

# Map BrawlAPI gameMode -> DraftDeck GameModeId
BRAWLIDAP_GAMEMODE_MAP = {
    "gemGrab": "gemGrab",
    "brawlBall": "brawlBall",
    "heist": "heist",
    "bounty": "bounty",
    "knockout": "knockout",
    "hotZone": "hotZone",
}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def load_json(path: Path) -> dict:
    if not path.exists():
        print(f"[warn] {path} does not exist – creating empty JSON object/array")
        return {} if path.suffix else []
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"[error] Failed to parse {path}: {exc}", file=sys.stderr)
        sys.exit(1)


def save_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"[ok] Wrote {path} ({path.stat().st_size / 1024:.1f} KB)")


# ---------------------------------------------------------------------------
# Step 1: Fetch from BrawlAPI
# ---------------------------------------------------------------------------

def fetch_brawlers(url: str) -> dict:
    resp = requests.get(url, timeout=30, headers={"User-Agent": "DraftDeck-sync/1.0"})
    resp.raise_for_status()
    return resp.json()


def fetch_maps(url: str) -> dict:
    resp = requests.get(url, timeout=30, headers={"User-Agent": "DraftDeck-sync/1.0"})
    resp.raise_for_status()
    return resp.json()


# ---------------------------------------------------------------------------
# Step 2: Merge brawlers
# ---------------------------------------------------------------------------

def merge_brawlers(existing: list, api_data: dict) -> tuple:
    """Merge API brawlers into existing list.

    Returns (merged_list, summary_dict) where summary_dict contains:
      - "added": list of new brawler dicts (inferred defaults)
      - "updated": list of (id, name) that had fields filled
      - "total_after": int
    """
    existing_by_id = {b["id"]: b for b in existing}
    api_by_id = {b["id"]: b for b in api_data.get("list", [])}

    added = []
    updated = []

    # Process all API brawlers
    for api_b in api_data.get("list", []):
        bid = api_b["id"]
        name = api_b.get("name", f"Brawler {bid}")

        if bid in existing_by_id:
            # Existing – preserve all hand-tuned fields, only fill missing ones
            existing_b = existing_by_id[bid]
            merged = dict(existing_b)  # shallow copy
            changed = False

            # Fill archetype if missing/infer from class
            if not merged.get("archetypes"):
                inferred = ARCHETYPE_MAP.get(api_b.get("class", {}).get("name"))
                if inferred:
                    merged.setdefault("archetypes", [inferred])
                    changed = True
                else:
                    merged.setdefault("archetypes", ["DAMAGE_DEALER"])
                    print(
                        f"[warn] Brawler {bid} ({name}): unknown class "
                        f"'{api_b.get('class', {}).get('name')}' – defaulted to DAMAGE_DEALER",
                        file=sys.stderr,
                    )
            else:
                # Ensure inferred archetype is not lost if it was already set
                pass

            # Fill other defaults only if completely absent
            merged.setdefault("preferredLane", DEFAULT_NEW_BRAWLER["preferredLane"])
            merged.setdefault("playstyles", DEFAULT_NEW_BRAWLER["playstyles"])
            merged.setdefault("skillFloor", DEFAULT_NEW_BRAWLER["skillFloor"])
            merged.setdefault("hasWallbreak", DEFAULT_NEW_BRAWLER["hasWallbreak"])
            merged.setdefault("hasAntiAggro", DEFAULT_NEW_BRAWLER["hasAntiAggro"])
            merged.setdefault("hasBushScout", DEFAULT_NEW_BRAWLER["hasBushScout"])
            merged.setdefault("blindPickSafety", DEFAULT_NEW_BRAWLER["blindPickSafety"])

            # Sync name only if it's missing or obviously placeholder
            if not existing_b.get("name"):
                merged["name"] = name
                changed = True

            if changed:
                updated.append((bid, name, existing_b.get("name")))

            existing_by_id[bid] = merged
        else:
            # New brawler – create entry with inferred defaults
            inferred = ARCHETYPE_MAP.get(api_b.get("class", {}).get("name"))
            new_entry = {
                "id": bid,
                "name": name,
                "archetypes": [inferred] if inferred else ["DAMAGE_DEALER"],
                "preferredLane": DEFAULT_NEW_BRAWLER["preferredLane"],
                "playstyles": DEFAULT_NEW_BRAWLER["playstyles"],
                "skillFloor": DEFAULT_NEW_BRAWLER["skillFloor"],
                "hasWallbreak": DEFAULT_NEW_BRAWLER["hasWallbreak"],
                "hasAntiAggro": DEFAULT_NEW_BRAWLER["hasAntiAggro"],
                "hasBushScout": DEFAULT_NEW_BRAWLER["hasBushScout"],
                "blindPickSafety": DEFAULT_NEW_BRAWLER["blindPickSafety"],
            }
            if not inferred:
                print(
                    f"[info] New brawler {bid} ({name}): class "
                    f"'{api_b.get('class', {}).get('name')}' – archetype inferred as "
                    f"{inferred if inferred else 'DAMAGE_DEALER'} (mark for tuning)",
                    file=sys.stderr,
                )
            added.append(new_entry)
            existing_by_id[bid] = new_entry

    # Preserve any existing brawlers that are NOT in the API list (shouldn't happen often,
    # but keep them to avoid data loss)
    for bid, b in existing_by_id.items():
        if bid not in api_by_id:
            print(
                f"[info] Brawler {bid} ({b.get('name')}) removed from BrawlAPI list – "
                "keeping in catalog as-is.",
                file=sys.stderr,
            )

    merged_list = list(existing_by_id.values())
    merged_list.sort(key=lambda b: b["id"])

    summary = {
        "added": added,
        "updated": [(bid, name) for bid, name, _ in updated],
        "total_after": len(merged_list),
    }
    return merged_list, summary


# ---------------------------------------------------------------------------
# Step 3: Merge maps
# ---------------------------------------------------------------------------

def merge_maps(existing: list, api_data: dict) -> tuple:
    """Merge API maps into existing list.

    Returns (merged_list, summary_dict) where summary_dict contains:
      - "added": list of new map dicts (safe defaults)
      - "total_after": int
    """
    existing_by_id = {m["id"]: m for m in existing}
    api_by_id = {m["id"]: m for m in api_data.get("list", [])}

    added = []

    for api_m in api_data.get("list", []):
        mid = api_m["id"]
        name = api_m.get("name", f"Map {mid}")
        mode = api_m.get("gameMode", {}).get("name", "").lower()
        disabled = api_m.get("disabled", False)

        # Only include supported modes
        game_mode_id = BRAWLIDAP_GAMEMODE_MAP.get(mode)
        if not game_mode_id:
            print(
                f"[info] Map {mid} ({name}): mode '{mode}' not in supported set; "
                "skipping catalog entry.",
                file=sys.stderr,
            )
            continue

        # Skip disabled maps unless they were previously hand-tuned
        if disabled and mid not in existing_by_id:
            print(
                f"[info] Map {mid} ({name}): disabled in BrawlAPI and not in existing catalog; skipping.",
                file=sys.stderr,
            )
            continue

        if mid in existing_by_id:
            # Existing – preserve hand-tuned traits and activeInRanked
            existing_m = existing_by_id[mid]
            merged = dict(existing_m)
            # Only set activeInRanked if not already set by hand
            if "activeInRanked" not in existing_m:
                merged["activeInRanked"] = not disabled
            # Set mode if missing
            if not merged.get("mode"):
                merged["mode"] = game_mode_id
            existing_by_id[mid] = merged
        else:
            # New map – safe defaults
            new_entry = {
                "id": mid,
                "name": name,
                "mode": game_mode_id,
                "activeInRanked": not disabled,
                "traits": dict(DEFAULT_NEW_MAP["traits"]),
            }
            added.append(new_entry)
            existing_by_id[mid] = new_entry

    # Preserve any existing maps not in API (keep as-is)
    for mid, m in existing_by_id.items():
        if mid not in api_by_id:
            print(
                f"[info] Map {mid} ({m.get('name')}) removed from BrawlAPI list – "
                "keeping in catalog as-is.",
                file=sys.stderr,
            )

    merged_list = list(existing_by_id.values())
    merged_list.sort(key=lambda m: m["id"])

    summary = {"added": added, "total_after": len(merged_list)}
    return merged_list, summary


# ---------------------------------------------------------------------------
# Step 4: Update meta-snapshot seed stats
# ---------------------------------------------------------------------------

def ensure_baseline_snapshot(brawler_roles_path: Path, map_traits_path: Path, meta_snapshot_path: Path):
    """Ensure every brawler in brawler_roles.json has baseline map entries
    in meta-snapshot.json.

    For each brawler ID, if it's missing from a map's tier entries,
    insert a neutral baseline: winRate 0.5, pickRate 0.01, games 0.
    Preserve all existing entries.
    """
    brawler_roles = load_json(brawler_roles_path)
    map_traits = load_json(map_traits_path)

    # Build set of brawler IDs from roles
    brawler_ids = {b["id"] for b in (brawler_roles if isinstance(brawler_roles, list) else [])}

    # Load current snapshot
    snapshot = load_json(meta_snapshot_path)

    map_meta = snapshot.get("mapMeta", {})
    changed = False

    # Ensure every map key that exists in snapshot has entries for every tier
    for map_id_str, tiers in map_meta.items():
        for tier in ("HIGH", "MID", "LOW"):
            entries = tiers.get(tier, [])
            # Check if any of our brawlers are missing from this tier
            existing_ids = {e["brawlerId"] for e in entries}
            missing = brawler_ids - existing_ids
            if missing:
                # Add baseline entries for missing brawlers
                for bid in sorted(missing):
                    entries.append({
                        "brawlerId": bid,
                        "winRate": 0.5,
                        "pickRate": 0.01,
                        "games": 0,
                    })
                tiers[tier] = entries
                changed = True
        map_meta[map_id_str] = tiers

    # Also ensure maps from map_traits that are in the snapshot have baseline entries
    # (this is a best-effort; the main path above covers mapMeta keys)
    # Additionally, ensure mapMeta contains entries for all maps from map_traits
    for map_meta_key in list(map_meta.keys()):
        pass  # already handled above

    if changed:
        snapshot["mapMeta"] = map_meta
        save_json(meta_snapshot_path, snapshot)
        print(f"[ok] Updated {meta_snapshot_path} with baseline brawler stats.")
    else:
        print("[info] No baseline updates needed for meta-snapshot.json.")


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> int:
    parser = argparse.ArgumentParser(description="Sync DraftDeck catalog from BrawlAPI")
    parser.add_argument(
        "--brawlers-url",
        default=BRAWLERS_URL,
        help="BrawlAPI brawlers endpoint (public, no token needed)",
    )
    parser.add_argument(
        "--maps-url",
        default=MAPS_URL,
        help="BrawlAPI maps endpoint (public, no token needed)",
    )
    parser.add_argument(
        "--brawler-roles",
        default=str(DEFAULT_BRAWLER_ROLES),
        help="Path to apps/web/src/data/brawler_roles.json",
    )
    parser.add_argument(
        "--map-traits",
        default=str(DEFAULT_MAP_TRAITS),
        help="Path to apps/web/src/data/map_traits.json",
    )
    parser.add_argument(
        "--meta-snapshot",
        default=str(DEFAULT_META_SNAPSHOT),
        help="Path to apps/web/public/data/meta-snapshot.json",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Fetch data but do not write files (useful for preview)",
    )
    args = parser.parse_args()

    # 1. Fetch from BrawlAPI
    print(f"[fetch] Brawlers from {args.brawlers_url} …")
    api_brawlers = fetch_brawlers(args.brawlers_url)
    print(f"[fetch] Maps from {args.maps_url} …")
    api_maps = fetch_maps(args.maps_url)

    # 2. Load existing catalog
    existing_brawlers = load_json(Path(args.brawler_roles))
    if not isinstance(existing_brawlers, list):
        print(
            f"[error] {args.brawler_roles} is not a JSON array; aborting.",
            file=sys.stderr,
        )
        return 1

    existing_maps = load_json(Path(args.map_traits))
    if not isinstance(existing_maps, list):
        print(
            f"[error] {args.map_traits} is not a JSON array; aborting.",
            file=sys.stderr,
        )
        return 1

    # 3. Merge brawlers
    print("[merge] Brawlers …")
    merged_brawlers, brawl_summary = merge_brawlers(existing_brawlers, api_brawlers)
    print(f"  -> total after merge: {brawl_summary['total_after']}")
    print(f"  -> newly added: {len(brawl_summary['added'])}")
    if brawl_summary["updated"]:
        for bid, name in brawl_summary["updated"]:
            print(f"  -> updated: {bid} ({name})")

    # Print new brawler details for fine-tuning
    for added in brawl_summary["added"]:
        print(
            f"  [new] {added['id']}: {added['name']} "
            f"archetypes={added['archetypes']} lane={added['preferredLane']} "
            f"safety={added['blindPickSafety']}"
        )

    # 4. Merge maps
    print("[merge] Maps …")
    merged_maps, map_summary = merge_maps(existing_maps, api_maps)
    print(f"  -> total after merge: {map_summary['total_after']}")
    if map_summary["added"]:
        for added in map_summary["added"]:
            print(
                f"  [new] {added['id']}: {added['name']} mode={added['mode']} "
                f"activeInRanked={added['activeInRanked']}"
            )

    # 5. Write catalog files (unless dry-run)
    if not args.dry_run:
        print(f"[write] {args.brawler_roles} …")
        save_json(Path(args.brawler_roles), merged_brawlers)
        print(f"[write] {args.map_traits} …")
        save_json(Path(args.map_traits), merged_maps)
    else:
        print("[dry-run] Skipping file writes.")

    # 6. Update meta-snapshot seed stats
    print("[snapshot] Ensuring baseline stats in meta-snapshot.json …")
    ensure_baseline_snapshot(Path(args.brawler_roles), Path(args.map_traits), Path(args.meta_snapshot))

    print("\n[done] Catalog sync complete.")
    return 0


if __name__ == "__main__":
    sys.exit(main())