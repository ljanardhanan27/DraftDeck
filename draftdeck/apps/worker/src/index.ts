export interface Env {
  BRAWL_API_TOKEN: string;
  ALLOWED_ORIGIN: string;
}

const VALID_TAG_REGEX = /^[0289PYLQGRJCUV]{3,12}$/;
const API_BASE = 'https://bsproxy.royaleapi.dev/v1';
const CACHE_TTL_SECONDS = 300;
const RANKED_MODES = new Set([
  'gemGrab',
  'brawlBall',
  'heist',
  'bounty',
  'knockout',
  'hotZone',
]);

type RankTier = 'LOW' | 'MID' | 'HIGH';

interface NormalizedBattlePlayer {
  tag: string;
  name: string;
  brawlerId: number;
  power: number;
  trophies: number;
}

interface NormalizedBattle {
  matchKey: string;
  battleTime: string | null;
  mapId: number;
  mode: string;
  rankTier: RankTier;
  result: 'victory' | 'defeat' | 'draw';
  playerBrawlerId: number;
  bluePicks: number[];
  redPicks: number[];
  bluePlayers: NormalizedBattlePlayer[];
  redPlayers: NormalizedBattlePlayer[];
}

function corsHeaders(origin: string): HeadersInit {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json',
  };
}

function normalizeTag(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/^#/, '')
    .replace(/O/g, '0');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizePlayer(value: unknown): NormalizedBattlePlayer | null {
  if (!isRecord(value)) return null;

  const brawler = isRecord(value.brawler) ? value.brawler : null;
  if (!brawler) return null;

  const brawlerId = toFiniteNumber(brawler.id, 0);
  const tag = typeof value.tag === 'string' ? value.tag : '';
  if (brawlerId <= 0 || !tag) return null;

  return {
    tag,
    name: typeof value.name === 'string' ? value.name : '',
    brawlerId,
    power: toFiniteNumber(brawler.power, 9),
    trophies: toFiniteNumber(brawler.trophies, 0),
  };
}

function estimateRankTier(players: NormalizedBattlePlayer[]): RankTier {
  if (players.length === 0) return 'MID';

  const totalPower = players.reduce((sum, player) => sum + player.power, 0);
  const totalTrophies = players.reduce((sum, player) => sum + player.trophies, 0);
  const avgPower = totalPower / players.length;
  const avgTrophies = totalTrophies / players.length;

  if (avgPower >= 10.5 && avgTrophies >= 800) return 'HIGH';
  if (avgPower >= 9.5) return 'MID';
  return 'LOW';
}

function isRankedBattle(type: string, mode: string): boolean {
  const normalizedType = type.toLowerCase();

  // Current Ranked battlelogs report `ranked` (or `teamRanked`). Older payloads may
  // omit the type entirely, in which case the mode is the only signal available.
  if (normalizedType) return normalizedType.includes('ranked');
  return RANKED_MODES.has(mode);
}

/** Converts one battlelog item into a Blue-perspective 3v3 Ranked match. */
export function normalizeBattle(item: unknown, playerTag: string): NormalizedBattle | null {
  if (!isRecord(item)) return null;

  const event = isRecord(item.event) ? item.event : null;
  const battle = isRecord(item.battle) ? item.battle : null;
  if (!event || !battle) return null;

  const mapId = toFiniteNumber(event.id, 0);
  const mode = typeof battle.mode === 'string' ? battle.mode : typeof event.mode === 'string' ? event.mode : '';
  const type = typeof battle.type === 'string' ? battle.type : '';

  if (mapId <= 0 || !RANKED_MODES.has(mode) || !isRankedBattle(type, mode)) return null;

  const teams = battle.teams;
  if (!Array.isArray(teams) || teams.length !== 2) return null;
  if (!Array.isArray(teams[0]) || !Array.isArray(teams[1])) return null;
  if (teams[0].length !== 3 || teams[1].length !== 3) return null;

  const teamA = teams[0].map(normalizePlayer);
  const teamB = teams[1].map(normalizePlayer);
  if (teamA.some((player) => player === null) || teamB.some((player) => player === null)) {
    return null;
  }

  const playersA = teamA as NormalizedBattlePlayer[];
  const playersB = teamB as NormalizedBattlePlayer[];
  const inA = playersA.some((player) => normalizeTag(player.tag) === playerTag);
  const inB = playersB.some((player) => normalizeTag(player.tag) === playerTag);
  if (inA === inB) return null;

  const result = battle.result;
  if (result !== 'victory' && result !== 'defeat' && result !== 'draw') return null;

  const bluePlayers = inA ? playersA : playersB;
  const redPlayers = inA ? playersB : playersA;
  const player = bluePlayers.find((entry) => normalizeTag(entry.tag) === playerTag);
  if (!player) return null;

  const battleTime = typeof item.battleTime === 'string' ? item.battleTime : null;
  const allTags = [...playersA, ...playersB].map((entry) => normalizeTag(entry.tag)).sort();

  return {
    matchKey: `${battleTime ?? 'unknown'}|${allTags.join('-')}`,
    battleTime,
    mapId,
    mode,
    rankTier: estimateRankTier([...playersA, ...playersB]),
    result,
    playerBrawlerId: player.brawlerId,
    bluePicks: bluePlayers.map((entry) => entry.brawlerId),
    redPicks: redPlayers.map((entry) => entry.brawlerId),
    bluePlayers,
    redPlayers,
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  origin: string,
  cacheable = false
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      ...(cacheable ? { 'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}` } : {}),
    },
  });
}

async function handlePlayer(
  url: URL,
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  rawTag: string,
  origin: string
): Promise<Response> {
  const cache = caches.default;
  const cacheKey = new Request(url.toString(), request);
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const upstreamUrl = `${API_BASE}/players/%23${rawTag}`;
  const apiRes = await fetch(upstreamUrl, {
    headers: {
      Authorization: `Bearer ${env.BRAWL_API_TOKEN}`,
      Accept: 'application/json',
    },
  });

  if (!apiRes.ok) {
    return jsonResponse(
      { error: 'Upstream API error', status: apiRes.status },
      apiRes.status === 404 ? 404 : 502,
      origin
    );
  }

  const rawPlayer = (await apiRes.json()) as {
    tag: string;
    name: string;
    trophies: number;
    brawlers?: Array<{
      id: number;
      power: number;
      trophies: number;
      gadgets?: unknown[];
      starPowers?: unknown[];
    }>;
  };

  const roster: Record<
    number,
    {
      power: number;
      trophies: number;
      hasGadget: boolean;
      hasStarPower: boolean;
      hasHypercharge: boolean;
    }
  > = {};

  for (const b of rawPlayer.brawlers ?? []) {
    roster[b.id] = {
      power: b.power,
      trophies: b.trophies,
      hasGadget: (b.gadgets?.length ?? 0) > 0,
      hasStarPower: (b.starPowers?.length ?? 0) > 0,
      hasHypercharge: false,
    };
  }

  const normalized = {
    tag: rawPlayer.tag,
    name: rawPlayer.name,
    trophies: rawPlayer.trophies,
    fetchedAt: new Date().toISOString(),
    inferredPlaystyles: [],
    roster,
  };

  const response = jsonResponse(normalized, 200, origin, true);
  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

async function handleBattles(
  url: URL,
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  rawTag: string,
  origin: string
): Promise<Response> {
  const cache = caches.default;
  const cacheKey = new Request(url.toString(), request);
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const upstreamUrl = `${API_BASE}/players/%23${rawTag}/battlelog`;
  const apiRes = await fetch(upstreamUrl, {
    headers: {
      Authorization: `Bearer ${env.BRAWL_API_TOKEN}`,
      Accept: 'application/json',
    },
  });

  if (!apiRes.ok) {
    return jsonResponse(
      { error: 'Upstream API error', status: apiRes.status },
      apiRes.status === 404 ? 404 : 502,
      origin
    );
  }

  const raw = (await apiRes.json()) as { items?: unknown[] };
  const battles: NormalizedBattle[] = [];

  for (const item of raw.items ?? []) {
    const battle = normalizeBattle(item, rawTag);
    if (battle) battles.push(battle);
  }

  battles.sort((a, b) => (b.battleTime ?? '').localeCompare(a.battleTime ?? ''));

  const response = jsonResponse(
    {
      tag: rawTag,
      fetchedAt: new Date().toISOString(),
      battles,
    },
    200,
    origin,
    true
  );

  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const origin = env.ALLOWED_ORIGIN || '*';

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const battlesMatch = url.pathname.match(/^\/api\/player\/([^/]+)\/battles$/);
    const playerMatch = url.pathname.match(/^\/api\/player\/([^/]+)$/);

    if (request.method !== 'GET' || (!battlesMatch && !playerMatch)) {
      return jsonResponse({ error: 'Not Found' }, 404, origin);
    }

    const rawTag = normalizeTag(decodeURIComponent((battlesMatch ?? playerMatch)![1]!));

    if (!VALID_TAG_REGEX.test(rawTag)) {
      return jsonResponse({ error: 'Invalid player tag format' }, 400, origin);
    }

    if (battlesMatch) {
      return handleBattles(url, request, env, ctx, rawTag, origin);
    }

    return handlePlayer(url, request, env, ctx, rawTag, origin);
  },
};
