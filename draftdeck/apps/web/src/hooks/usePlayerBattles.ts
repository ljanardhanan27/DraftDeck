import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BattleLogResponse,
  NormalizedBattle,
  NormalizedBattlePlayer,
} from '../types/draft';

const CACHE_PREFIX = 'draftdeck:battles:';
const CACHE_TTL_MS = 5 * 60 * 1000;

export interface UsePlayerBattlesResult {
  battles: NormalizedBattle[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

interface CachedBattles {
  savedAt: number;
  battles: NormalizedBattle[];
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

function isBattlePlayer(value: unknown): value is NormalizedBattlePlayer {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;

  return (
    typeof candidate.tag === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.brawlerId === 'number' &&
    typeof candidate.power === 'number' &&
    typeof candidate.trophies === 'number'
  );
}

function isNormalizedBattle(value: unknown): value is NormalizedBattle {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;

  return (
    typeof candidate.matchKey === 'string' &&
    (typeof candidate.battleTime === 'string' || candidate.battleTime === null) &&
    typeof candidate.mapId === 'number' &&
    typeof candidate.mode === 'string' &&
    (candidate.rankTier === 'LOW' ||
      candidate.rankTier === 'MID' ||
      candidate.rankTier === 'HIGH') &&
    (candidate.result === 'victory' ||
      candidate.result === 'defeat' ||
      candidate.result === 'draw') &&
    typeof candidate.playerBrawlerId === 'number' &&
    Array.isArray(candidate.bluePicks) &&
    candidate.bluePicks.every((id) => typeof id === 'number') &&
    Array.isArray(candidate.redPicks) &&
    candidate.redPicks.every((id) => typeof id === 'number') &&
    Array.isArray(candidate.bluePlayers) &&
    candidate.bluePlayers.every(isBattlePlayer) &&
    Array.isArray(candidate.redPlayers) &&
    candidate.redPlayers.every(isBattlePlayer)
  );
}

function isBattleLogResponse(value: unknown): value is BattleLogResponse {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;

  return (
    typeof candidate.tag === 'string' &&
    typeof candidate.fetchedAt === 'string' &&
    Array.isArray(candidate.battles) &&
    candidate.battles.every(isNormalizedBattle)
  );
}

function readCache(tag: string, allowStale = false): NormalizedBattle[] | null {
  const store = storage();
  if (!store) return null;

  try {
    const raw = store.getItem(`${CACHE_PREFIX}${tag}`);
    if (!raw) return null;

    const cached = JSON.parse(raw) as Partial<CachedBattles>;
    if (
      typeof cached.savedAt !== 'number' ||
      !Array.isArray(cached.battles) ||
      !cached.battles.every(isNormalizedBattle)
    ) {
      return null;
    }

    if (!allowStale && Date.now() - cached.savedAt > CACHE_TTL_MS) {
      store.removeItem(`${CACHE_PREFIX}${tag}`);
      return null;
    }

    return cached.battles;
  } catch {
    return null;
  }
}

function writeCache(tag: string, battles: NormalizedBattle[]): void {
  const store = storage();
  if (!store) return;

  try {
    const payload: CachedBattles = { savedAt: Date.now(), battles };
    store.setItem(`${CACHE_PREFIX}${tag}`, JSON.stringify(payload));
  } catch {
    // Quota / private mode failures are non-fatal; the worker edge cache still helps.
  }
}

export function usePlayerBattles(rawTag: string | null): UsePlayerBattlesResult {
  const tag = rawTag ? normalizeTag(rawTag) : null;
  const [battles, setBattles] = useState<NormalizedBattle[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const requestId = useRef(0);

  const refresh = useCallback(() => setNonce((value) => value + 1), []);

  useEffect(() => {
    const id = ++requestId.current;

    if (!tag) {
      setBattles([]);
      setError(null);
      setLoading(false);
      return;
    }

    if (nonce === 0) {
      const fresh = readCache(tag);
      if (fresh) {
        setBattles(fresh);
        setError(null);
        setLoading(false);
        return;
      }
    }

    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline) {
      const stale = readCache(tag, true);
      if (stale) {
        setBattles(stale);
        setError('You are offline. Showing cached battle history.');
      } else {
        setBattles([]);
        setError('You are offline. Reconnect to review recent matches.');
      }
      setLoading(false);
      return;
    }

    setBattles([]);
    setError(null);
    setLoading(true);

    void (async () => {
      try {
        const baseUrl = import.meta.env.VITE_WORKER_URL || '';
        const response = await fetch(
          `${baseUrl}/api/player/${encodeURIComponent(tag)}/battles`,
          { headers: { Accept: 'application/json' } }
        );

        if (id !== requestId.current) return;

        if (response.status === 400) {
          setError('Invalid player tag.');
          return;
        }

        if (response.status === 404) {
          setError(`No player found for #${tag}.`);
          return;
        }

        if (!response.ok) {
          setError(`Battle service error (HTTP ${response.status}). Try again shortly.`);
          return;
        }

        const data: unknown = await response.json();
        if (id !== requestId.current) return;

        if (!isBattleLogResponse(data)) {
          setError('Battle service returned an unexpected response.');
          return;
        }

        writeCache(tag, data.battles);
        setBattles(data.battles);
      } catch {
        if (id !== requestId.current) return;

        const stale = readCache(tag, true);
        if (stale) {
          setBattles(stale);
          setError('Could not reach the battle service. Showing cached history.');
        } else {
          setError('Could not reach the battle service. Check your connection and try again.');
        }
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    })();
  }, [tag, nonce]);

  return { battles, loading, error, refresh };
}
