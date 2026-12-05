export interface Env {
  BRAWL_API_TOKEN: string;
  ALLOWED_ORIGIN: string;
}

const VALID_TAG_REGEX = /^[0289PYLQGRJCUV]{3,12}$/;

function corsHeaders(origin: string): HeadersInit {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json',
  };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const origin = env.ALLOWED_ORIGIN || '*';

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const match = url.pathname.match(/^\/api\/player\/([^/]+)$/);
    if (request.method !== 'GET' || !match) {
      return new Response(JSON.stringify({ error: 'Not Found' }), {
        status: 404,
        headers: corsHeaders(origin),
      });
    }

    const rawTag = decodeURIComponent(match[1]!)
      .toUpperCase()
      .replace(/^#/, '')
      .replace(/O/g, '0');

    if (!VALID_TAG_REGEX.test(rawTag)) {
      return new Response(JSON.stringify({ error: 'Invalid player tag format' }), {
        status: 400,
        headers: corsHeaders(origin),
      });
    }

    const cache = caches.default;
    const cacheKey = new Request(url.toString(), request);
    const cached = await cache.match(cacheKey);
    if (cached) return cached;

    const upstreamUrl = `https://bsproxy.royaleapi.dev/v1/players/%23${rawTag}`;
    const apiRes = await fetch(upstreamUrl, {
      headers: {
        Authorization: `Bearer ${env.BRAWL_API_TOKEN}`,
        Accept: 'application/json',
      },
    });

    if (!apiRes.ok) {
      return new Response(
        JSON.stringify({ error: 'Upstream API error', status: apiRes.status }),
        { status: apiRes.status === 404 ? 404 : 502, headers: corsHeaders(origin) }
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

    const response = new Response(JSON.stringify(normalized), {
      status: 200,
      headers: {
        ...corsHeaders(origin),
        'Cache-Control': 'public, max-age=300',
      },
    });

    ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  },
};
