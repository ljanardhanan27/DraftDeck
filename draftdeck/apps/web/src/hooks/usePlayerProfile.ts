import { useCallback, useRef, useState } from 'react';
import brawlerRolesData from '../data/brawler_roles.json';
import { withInferredPlaystyles } from '../engine/playerProfile';
import type { BrawlerStaticMeta, PlayerProfile } from '../types/draft';

const BRAWLERS = brawlerRolesData as BrawlerStaticMeta[];
const BRAWLER_MAP: Record<number, BrawlerStaticMeta> = Object.fromEntries(
  BRAWLERS.map((brawler) => [brawler.id, brawler])
);

const VALID_TAG_REGEX = /^[0289PYLQGRJCUV]{3,12}$/;
const CACHE_PREFIX = 'draftdeck:player:';
const CACHE_TTL_MS = 10 * 60 * 1000;

export interface UsePlayerProfileResult {
  profile: PlayerProfile | null;
  loading: boolean;
  error: string | null;
  loadTag: (rawTag: string) => Promise<void>;
  loadDemo: () => void;
  clear: () => void;
}

interface CachedProfile {
  savedAt: number;
  profile: PlayerProfile;
}

function normalizeTag(rawTag: string): string {
  return rawTag.trim().toUpperCase().replace(/^#/, '').replace(/O/g, '0');
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function isPlayerProfile(value: unknown): value is PlayerProfile {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.tag === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.trophies === 'number' &&
    typeof candidate.fetchedAt === 'string' &&
    !!candidate.roster &&
    typeof candidate.roster === 'object'
  );
}

function readCache(tag: string, allowStale = false): PlayerProfile | null {
  const store = storage();
  if (!store) return null;

  try {
    const raw = store.getItem(`${CACHE_PREFIX}${tag}`);
    if (!raw) return null;

    const cached = JSON.parse(raw) as Partial<CachedProfile>;
    if (typeof cached.savedAt !== 'number' || !isPlayerProfile(cached.profile)) {
      return null;
    }

    const age = Date.now() - cached.savedAt;
    if (!allowStale && age > CACHE_TTL_MS) {
      store.removeItem(`${CACHE_PREFIX}${tag}`);
      return null;
    }

    return cached.profile;
  } catch {
    return null;
  }
}

function writeCache(tag: string, profile: PlayerProfile): void {
  const store = storage();
  if (!store) return;

  try {
    const payload: CachedProfile = { savedAt: Date.now(), profile };
    store.setItem(`${CACHE_PREFIX}${tag}`, JSON.stringify(payload));
  } catch {
    // Ignore quota / private-mode failures; caching is best-effort.
  }
}

function buildDemoProfile(): PlayerProfile {
  const roster: PlayerProfile['roster'] = {};

  BRAWLERS.slice(0, 18).forEach((brawler, index) => {
    const power = index % 7 === 0 ? 9 : index % 3 === 0 ? 10 : 11;
    roster[brawler.id] = {
      power,
      trophies: Math.max(120, 1400 - index * 60),
      hasGadget: index % 2 === 0,
      hasStarPower: index % 3 !== 0,
      hasHypercharge: index < 3,
    };
  });

  return withInferredPlaystyles(
    {
      tag: '#DEMO',
      name: 'Demo Roster',
      trophies: 12500,
      fetchedAt: new Date().toISOString(),
      inferredPlaystyles: [],
      roster,
    },
    BRAWLER_MAP
  );
}

function enrich(profile: PlayerProfile): PlayerProfile {
  return withInferredPlaystyles(profile, BRAWLER_MAP);
}

export function usePlayerProfile(): UsePlayerProfileResult {
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const loadTag = useCallback(async (rawTag: string) => {
    const tag = normalizeTag(rawTag);
    const id = ++requestId.current;
    setError(null);

    if (!VALID_TAG_REGEX.test(tag)) {
      setError('Invalid tag. Use the in-game tag after the # (e.g. 2PP).');
      setLoading(false);
      return;
    }

    const fresh = readCache(tag);
    if (fresh) {
      setProfile(enrich(fresh));
      setLoading(false);
      return;
    }

    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline) {
      const stale = readCache(tag, true);
      if (stale) {
        setProfile(enrich(stale));
        setError('You are offline. Showing the cached roster.');
      } else {
        setError('You are offline. Reconnect to load this player.');
      }
      setLoading(false);
      return;
    }

    setLoading(true);

    try {
      const baseUrl = import.meta.env.VITE_WORKER_URL || '';
      const response = await fetch(
        `${baseUrl}/api/player/${encodeURIComponent(tag)}`,
        { headers: { Accept: 'application/json' } }
      );

      if (id !== requestId.current) return;

      if (response.status === 400) {
        setError('Invalid tag. Use the in-game tag after the # (e.g. 2PP).');
        return;
      }

      if (response.status === 404) {
        setError(`No player found for #${tag}. Check the tag and try again.`);
        return;
      }

      if (!response.ok) {
        setError(`Player service error (HTTP ${response.status}). Try again shortly.`);
        return;
      }

      const data: unknown = await response.json();
      if (id !== requestId.current) return;

      if (!isPlayerProfile(data)) {
        setError('Player service returned an unexpected response.');
        return;
      }

      const next = enrich(data);
      writeCache(tag, next);
      setProfile(next);
    } catch {
      if (id !== requestId.current) return;

      const stale = readCache(tag, true);
      if (stale) {
        setProfile(enrich(stale));
        setError('Could not reach the player service. Showing the cached roster.');
      } else {
        setError('Could not reach the player service. Check your connection and try again.');
      }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  const loadDemo = useCallback(() => {
    requestId.current += 1;
    setProfile(buildDemoProfile());
    setError(null);
    setLoading(false);
  }, []);

  const clear = useCallback(() => {
    requestId.current += 1;
    setProfile(null);
    setError(null);
    setLoading(false);
  }, []);

  return { profile, loading, error, loadTag, loadDemo, clear };
}
