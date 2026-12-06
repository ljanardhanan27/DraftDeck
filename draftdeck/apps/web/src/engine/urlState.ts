import type { DraftFormat, DraftState, RankTier } from '../types/draft';

const RANK_TIERS: RankTier[] = ['LOW', 'MID', 'HIGH'];
const FORMATS: DraftFormat[] = ['RANKED_1221', 'ESPORTS_GLOBAL', 'NO_BANS'];

export const MAX_BANS_PER_TEAM = 3;
export const MAX_PICKS_PER_TEAM = 3;
export const MAX_GLOBAL_BANS = 2;

function parsePositiveInt(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** Parses a comma-separated id list, dropping invalid/duplicate ids and capping length. */
function parseIdList(raw: string | null, limit: number): number[] {
  if (!raw) return [];

  const ids: number[] = [];
  for (const part of raw.split(',')) {
    const id = parsePositiveInt(part.trim());
    if (id === null || ids.includes(id)) continue;
    ids.push(id);
    if (ids.length >= limit) break;
  }
  return ids;
}

function setList(params: URLSearchParams, key: string, ids: number[]): void {
  if (ids.length > 0) params.set(key, ids.join(','));
}

/**
 * Serializes a DraftState into a URL query string (without the leading `?`).
 * Pure and deterministic: no DOM access, safe to unit test and run anywhere.
 */
export function serializeDraftState(state: DraftState): string {
  const params = new URLSearchParams();
  params.set('m', String(state.mapId));
  params.set('fp', state.firstPickTeam === 'BLUE' ? 'B' : 'R');
  params.set('r', state.rankTier);
  params.set('f', state.format);
  setList(params, 'bb', state.blueBans);
  setList(params, 'rb', state.redBans);
  setList(params, 'bp', state.bluePicks);
  setList(params, 'rp', state.redPicks);
  setList(params, 'gb', state.globalBans);
  return params.toString();
}

/**
 * Parses a DraftState from a URL query string (`?m=...&fp=B&...`).
 *
 * Missing or invalid values fall back to `fallback`. Lists are sanitized:
 * invalid ids are dropped, entries are deduped and capped, picks may not
 * collide with bans, and global bans may not collide with set bans. Cross-team
 * duplicate bans are preserved because Ranked allows them.
 *
 * Pure: accepts the query string as an argument and never reads `window`.
 */
export function parseDraftState(search: string, fallback: DraftState): DraftState {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  const mapId = parsePositiveInt(params.get('m') ?? '') ?? fallback.mapId;

  const fp = params.get('fp');
  const firstPickTeam = fp === 'R' ? 'RED' : fp === 'B' ? 'BLUE' : fallback.firstPickTeam;

  const rankRaw = params.get('r');
  const rankTier = RANK_TIERS.includes(rankRaw as RankTier)
    ? (rankRaw as RankTier)
    : fallback.rankTier;

  const formatRaw = params.get('f');
  const format = FORMATS.includes(formatRaw as DraftFormat)
    ? (formatRaw as DraftFormat)
    : fallback.format;

  const blueBans = parseIdList(params.get('bb'), MAX_BANS_PER_TEAM);
  const redBans = parseIdList(params.get('rb'), MAX_BANS_PER_TEAM);

  const globalBans =
    format === 'ESPORTS_GLOBAL'
      ? parseIdList(params.get('gb'), MAX_GLOBAL_BANS + MAX_BANS_PER_TEAM * 2)
          .filter((id) => !blueBans.includes(id) && !redBans.includes(id))
          .slice(0, MAX_GLOBAL_BANS)
      : [];

  const banned = new Set([...blueBans, ...redBans, ...globalBans]);
  const usedPicks = new Set<number>();

  const parsePicks = (raw: string | null): number[] => {
    const picks: number[] = [];
    for (const id of parseIdList(raw, MAX_PICKS_PER_TEAM)) {
      if (banned.has(id) || usedPicks.has(id)) continue;
      usedPicks.add(id);
      picks.push(id);
    }
    return picks;
  };

  const bluePicks = parsePicks(params.get('bp'));
  const redPicks = parsePicks(params.get('rp'));

  return {
    mapId,
    format,
    firstPickTeam,
    rankTier,
    preferredPlaystyles: [...fallback.preferredPlaystyles],
    minPowerLevel: fallback.minPowerLevel,
    hideUnderleveled: fallback.hideUnderleveled,
    blueBans,
    redBans,
    bluePicks,
    redPicks,
    globalBans,
  };
}
