import { useEffect, useMemo, useState } from 'react';
import {
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Swords,
  UserRound,
  X,
} from 'lucide-react';
import brawlerRolesData from './data/brawler_roles.json';
import mapTraitsData from './data/map_traits.json';
import { BrawlerAvatar } from './components/BrawlerAvatar';
import { FooterDisclaimer } from './components/FooterDisclaimer';
import { getCurrentPickContext, recommendBans, recommendPicks } from './engine/scorer';
import { usePlayerProfile } from './hooks/usePlayerProfile';
import type {
  BrawlerStaticMeta,
  DraftState,
  MapStaticMeta,
  MetaSnapshot,
  PlaystyleTag,
  RankTier,
  TeamSide,
} from './types/draft';

const BRAWLER_LIST = brawlerRolesData as BrawlerStaticMeta[];
const BRAWLER_MAP: Record<number, BrawlerStaticMeta> = Object.fromEntries(
  BRAWLER_LIST.map((b) => [b.id, b])
);
const MAP_LIST = mapTraitsData as MapStaticMeta[];
const MAP_RECORD: Record<number, MapStaticMeta> = Object.fromEntries(
  MAP_LIST.map((m) => [m.id, m])
);

const PLAYSTYLES: PlaystyleTag[] = ['AGGRO', 'CONTROL', 'POKE', 'BURST', 'SUPPORT'];

type ActionMode = 'PICK' | 'BLUE_BAN' | 'RED_BAN';

function powerBadgeClass(power: number): string {
  if (power >= 11) return 'bg-emerald-400 text-slate-950';
  if (power >= 10) return 'bg-sky-400 text-slate-950';
  return 'bg-amber-400 text-slate-950';
}

export default function App() {
  const [snapshot, setSnapshot] = useState<MetaSnapshot | null>(null);
  const [query, setQuery] = useState('');
  const [actionMode, setActionMode] = useState<ActionMode>('PICK');
  const [draft, setDraft] = useState<DraftState>({
    mapId: MAP_LIST[0]!.id,
    format: 'RANKED_1221',
    firstPickTeam: 'BLUE',
    rankTier: 'HIGH',
    preferredPlaystyles: [],
    minPowerLevel: 11,
    hideUnderleveled: false,
    blueBans: [],
    redBans: [],
    bluePicks: [],
    redPicks: [],
  });

  const {
    profile: player,
    loading: playerLoading,
    error: playerError,
    loadTag,
    loadDemo,
    clear: clearPlayer,
  } = usePlayerProfile();
  const [tagInput, setTagInput] = useState('');

  useEffect(() => {
    fetch('/data/meta-snapshot.json')
      .then((res) => res.json() as Promise<MetaSnapshot>)
      .then(setSnapshot)
      .catch((err) => console.error('Failed to load meta snapshot:', err));
  }, []);

  const pickCtx = useMemo(() => getCurrentPickContext(draft), [draft]);

  const recommendations = useMemo(() => {
    if (!snapshot) return [];
    return recommendPicks(draft, snapshot, BRAWLER_MAP, MAP_RECORD, player ?? undefined);
  }, [draft, snapshot, player]);

  const banRecommendations = useMemo(() => {
    if (!snapshot) return [];
    return recommendBans(draft, snapshot, BRAWLER_MAP);
  }, [draft, snapshot]);

  const unavailableForPick = useMemo(
    () => new Set([...draft.blueBans, ...draft.redBans, ...draft.bluePicks, ...draft.redPicks]),
    [draft]
  );

  const filteredBrawlers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return BRAWLER_LIST.filter((b) => !q || b.name.toLowerCase().includes(q));
  }, [query]);

  function handleSelectBrawler(brawlerId: number) {
    if (actionMode === 'BLUE_BAN') {
      if (draft.blueBans.includes(brawlerId) || draft.blueBans.length >= 3) return;
      setDraft((d) => ({ ...d, blueBans: [...d.blueBans, brawlerId] }));
      return;
    }
    if (actionMode === 'RED_BAN') {
      if (draft.redBans.includes(brawlerId) || draft.redBans.length >= 3) return;
      setDraft((d) => ({ ...d, redBans: [...d.redBans, brawlerId] }));
      return;
    }
    if (unavailableForPick.has(brawlerId) || !pickCtx.activeTeam) return;
    setDraft((d) =>
      pickCtx.activeTeam === 'BLUE'
        ? { ...d, bluePicks: [...d.bluePicks, brawlerId] }
        : { ...d, redPicks: [...d.redPicks, brawlerId] }
    );
    setQuery('');
  }

  function resetDraft() {
    setDraft((d) => ({
      ...d,
      blueBans: [],
      redBans: [],
      bluePicks: [],
      redPicks: [],
    }));
    setActionMode('PICK');
  }

  function togglePlaystyle(style: PlaystyleTag) {
    setDraft((d) => ({
      ...d,
      preferredPlaystyles: d.preferredPlaystyles.includes(style)
        ? d.preferredPlaystyles.filter((s) => s !== style)
        : [...d.preferredPlaystyles, style],
    }));
  }

  const currentMap = MAP_RECORD[draft.mapId]!;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-[#0B1120]/95 backdrop-blur px-4 py-3">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-500 shadow-lg">
              <Swords className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-black tracking-tight text-white">DraftDeck</h1>
              <p className="text-[11px] font-medium text-slate-400">
                Zero-Cost Ranked Meta &amp; Counter Agent
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select Ranked Map"
              value={draft.mapId}
              onChange={(e) => {
                setDraft((d) => ({ ...d, mapId: Number(e.target.value) }));
                resetDraft();
              }}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white focus:border-blue-500 focus:outline-none"
            >
              {MAP_LIST.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.mode})
                </option>
              ))}
            </select>

            <select
              aria-label="Rank Tier"
              value={draft.rankTier}
              onChange={(e) => setDraft((d) => ({ ...d, rankTier: e.target.value as RankTier }))}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm font-semibold text-slate-200"
            >
              <option value="HIGH">Legendary / Masters+</option>
              <option value="MID">Diamond / Mythic</option>
              <option value="LOW">Bronze – Gold</option>
            </select>

            <button
              onClick={() =>
                setDraft((d) => ({
                  ...d,
                  firstPickTeam: (d.firstPickTeam === 'BLUE' ? 'RED' : 'BLUE') as TeamSide,
                }))
              }
              className={`rounded-lg px-3 py-1.5 text-xs font-bold uppercase tracking-wide ${
                draft.firstPickTeam === 'BLUE'
                  ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                  : 'bg-red-600/20 text-red-300 border border-red-500/40'
              }`}
            >
              1st Pick: {draft.firstPickTeam === 'BLUE' ? 'Your Team' : 'Enemy'}
            </button>

            <button
              onClick={resetDraft}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
            </div>
          </div>

          {/* Compact Player Tag Bar */}
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              <UserRound className="h-3.5 w-3.5" />
              <span>Player</span>
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                void loadTag(tagInput);
              }}
              className="flex flex-wrap items-center gap-1.5"
            >
              <div className="flex items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 focus-within:border-blue-500">
                <span className="text-sm font-bold text-slate-500">#</span>
                <input
                  value={tagInput}
                  onChange={(event) => setTagInput(event.target.value)}
                  placeholder="2PP"
                  aria-label="Player tag"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={13}
                  className="w-24 bg-transparent text-sm font-bold uppercase tracking-wide text-white placeholder-slate-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={playerLoading}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {playerLoading ? 'Loading…' : 'Load Roster'}
              </button>
              <button
                type="button"
                onClick={loadDemo}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
              >
                Demo Profile
              </button>
            </form>

            {player && (
              <div className="flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-600/10 px-2.5 py-1 text-xs">
                <span className="font-bold text-white">{player.name}</span>
                <span className="font-semibold text-slate-400">
                  {player.trophies.toLocaleString()} trophies
                </span>
                {player.inferredPlaystyles.length > 0 && (
                  <span className="font-semibold text-blue-300">
                    {player.inferredPlaystyles.join(' · ')}
                  </span>
                )}
                <button
                  type="button"
                  onClick={clearPlayer}
                  aria-label="Clear player profile"
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <input
                  type="checkbox"
                  checked={draft.hideUnderleveled}
                  onChange={(event) =>
                    setDraft((d) => ({ ...d, hideUnderleveled: event.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-blue-500"
                />
                Hide below
              </label>
              <select
                aria-label="Minimum power level"
                value={draft.minPowerLevel}
                onChange={(event) =>
                  setDraft((d) => ({ ...d, minPowerLevel: Number(event.target.value) }))
                }
                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-bold text-slate-200 focus:border-blue-500 focus:outline-none"
              >
                <option value={11}>P11</option>
                <option value={10}>P10</option>
                <option value={9}>P9</option>
              </select>
            </div>

            {playerError && (
              <span className="w-full rounded-lg bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-300 sm:w-auto">
                {playerError}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 px-4 py-5">
        {/* Draft Board */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Blue Team */}
          <div className="rounded-2xl border border-blue-500/30 bg-[#131C31] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-black uppercase tracking-wider text-blue-400">
                Your Team (Blue)
              </span>
              <button
                onClick={() => setActionMode(actionMode === 'BLUE_BAN' ? 'PICK' : 'BLUE_BAN')}
                className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                  actionMode === 'BLUE_BAN'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {actionMode === 'BLUE_BAN' ? 'Done Banning' : '+ Add Ban'}
              </button>
            </div>
            <div className="mb-3 flex gap-2">
              {[0, 1, 2].map((i) => {
                const id = draft.bluePicks[i];
                const b = id ? BRAWLER_MAP[id] : undefined;
                return (
                  <div
                    key={i}
                    className="flex h-16 flex-1 items-center justify-center rounded-xl border border-blue-500/30 bg-slate-900/70"
                  >
                    {b ? (
                      <BrawlerAvatar brawlerId={b.id} name={b.name} size="md" />
                    ) : (
                      <span className="text-xs font-bold text-slate-500">Pick {i + 1}</span>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <span className="font-semibold">Bans:</span>
              {draft.blueBans.length === 0 && <span className="italic text-slate-500">None</span>}
              {draft.blueBans.map((id) => (
                <span
                  key={id}
                  className="rounded bg-slate-800 px-2 py-0.5 font-semibold text-red-300 line-through"
                >
                  {BRAWLER_MAP[id]?.name}
                </span>
              ))}
            </div>
          </div>

          {/* Center Status & Map Traits */}
          <div className="flex flex-col items-center justify-between rounded-2xl border border-slate-700 bg-[#131C31] p-4 text-center">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
                {currentMap.mode}
              </p>
              <h2 className="text-xl font-black text-white">{currentMap.name}</h2>
              <div className="mt-2 flex flex-wrap justify-center gap-1.5 text-[11px] font-semibold">
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-slate-300">
                  Openness {currentMap.traits.openness}/5
                </span>
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-emerald-300">
                  Bushes {currentMap.traits.bushDensity}/5
                </span>
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-amber-300">
                  Walls {currentMap.traits.wallDensity}/5
                </span>
              </div>
            </div>

            <div className="mt-4 w-full rounded-xl bg-slate-900/90 px-3 py-2.5">
              {actionMode !== 'PICK' ? (
                <p className="text-xs font-extrabold uppercase text-amber-400">
                  Ban Mode: Click brawlers below to ban for{' '}
                  {actionMode === 'BLUE_BAN' ? 'Your Team' : 'Enemy'}
                </p>
              ) : pickCtx.activeTeam ? (
                <p className="text-sm font-black">
                  Slot {pickCtx.slot}/6:{' '}
                  <span
                    className={
                      pickCtx.activeTeam === 'BLUE' ? 'text-blue-400' : 'text-red-400'
                    }
                  >
                    {pickCtx.activeTeam === 'BLUE' ? 'YOUR PICK' : 'ENEMY PICK'}
                  </span>
                </p>
              ) : (
                <p className="text-sm font-black text-emerald-400">Draft Complete!</p>
              )}
            </div>
          </div>

          {/* Red Team */}
          <div className="rounded-2xl border border-red-500/30 bg-[#131C31] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-black uppercase tracking-wider text-red-400">
                Enemy Team (Red)
              </span>
              <button
                onClick={() => setActionMode(actionMode === 'RED_BAN' ? 'PICK' : 'RED_BAN')}
                className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                  actionMode === 'RED_BAN'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {actionMode === 'RED_BAN' ? 'Done Banning' : '+ Add Ban'}
              </button>
            </div>
            <div className="mb-3 flex gap-2">
              {[0, 1, 2].map((i) => {
                const id = draft.redPicks[i];
                const b = id ? BRAWLER_MAP[id] : undefined;
                return (
                  <div
                    key={i}
                    className="flex h-16 flex-1 items-center justify-center rounded-xl border border-red-500/30 bg-slate-900/70"
                  >
                    {b ? (
                      <BrawlerAvatar brawlerId={b.id} name={b.name} size="md" />
                    ) : (
                      <span className="text-xs font-bold text-slate-500">Pick {i + 1}</span>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <span className="font-semibold">Bans:</span>
              {draft.redBans.length === 0 && <span className="italic text-slate-500">None</span>}
              {draft.redBans.map((id) => (
                <span
                  key={id}
                  className="rounded bg-slate-800 px-2 py-0.5 font-semibold text-red-300 line-through"
                >
                  {BRAWLER_MAP[id]?.name}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Playstyle Selector */}
        <section className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-[#131C31] px-4 py-2.5">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Your Playstyle:
          </span>
          {PLAYSTYLES.map((style) => {
            const active = draft.preferredPlaystyles.includes(style);
            return (
              <button
                key={style}
                onClick={() => togglePlaystyle(style)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                  active
                    ? 'bg-blue-600 text-white shadow'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {style}
              </button>
            );
          })}
        </section>

        {/* Recommendations Strip (Picks or Bans) */}
        <section className="rounded-2xl border border-slate-700 bg-[#131C31] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-black uppercase tracking-wider text-amber-400">
              {actionMode === 'PICK' ? (
                <>
                  <Sparkles className="h-4 w-4" /> Top Recommendations for Slot {pickCtx.slot}
                </>
              ) : (
                <>
                  <ShieldAlert className="h-4 w-4" /> Smart Ban Priorities
                </>
              )}
            </h3>
            {snapshot && (
              <span className="text-[11px] text-slate-400">
                Meta Snapshot: {snapshot.totalMatchesAnalyzed.toLocaleString()} matches
              </span>
            )}
          </div>

          {actionMode !== 'PICK' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {banRecommendations.slice(0, 4).map((ban) => {
                const b = BRAWLER_MAP[ban.brawlerId];
                if (!b) return null;
                const power = player?.roster[b.id]?.power;
                return (
                  <button
                    key={b.id}
                    onClick={() => handleSelectBrawler(b.id)}
                    className="flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-900/80 p-3 text-left hover:border-amber-400"
                  >
                    <BrawlerAvatar brawlerId={b.id} name={b.name} size="md" />
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="font-extrabold text-white">{b.name}</p>
                        {power !== undefined && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-black ${powerBadgeClass(power)}`}
                          >
                            P{power}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-amber-300">{ban.reason}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {recommendations.slice(0, 5).map((rec, idx) => {
                const b = BRAWLER_MAP[rec.brawlerId];
                if (!b) return null;
                return (
                  <button
                    key={b.id}
                    onClick={() => handleSelectBrawler(b.id)}
                    className={`flex flex-col justify-between rounded-xl border p-3 text-left transition hover:-translate-y-0.5 ${
                      idx === 0
                        ? 'border-amber-400/70 bg-gradient-to-b from-amber-500/10 to-slate-900'
                        : 'border-slate-700 bg-slate-900/80 hover:border-blue-400'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <BrawlerAvatar brawlerId={b.id} name={b.name} size="md" />
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-black text-white">{b.name}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="rounded bg-blue-600/30 px-1.5 py-0.5 text-[10px] font-black text-blue-300">
                            {rec.score}% FIT
                          </span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                            {rec.recommendedLane}
                          </span>
                          {rec.playerPowerLevel !== undefined && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-black ${powerBadgeClass(rec.playerPowerLevel)}`}
                            >
                              P{rec.playerPowerLevel}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1">
                      {rec.reasons.map((r, rIdx) => (
                        <span
                          key={rIdx}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            r.impact === 'POSITIVE'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-red-500/15 text-red-300'
                          }`}
                        >
                          {r.label}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Fast Brawler Picker Grid */}
        <section className="rounded-2xl border border-slate-800 bg-[#131C31] p-4">
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Quick search brawler (e.g. Piper, Gus, Frank)..."
              className="w-full bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-6 md:grid-cols-8">
            {filteredBrawlers.map((b) => {
              const disabled = actionMode === 'PICK' && unavailableForPick.has(b.id);
              const power = player?.roster[b.id]?.power;
              const underLeveled =
                power !== undefined && draft.hideUnderleveled && power < draft.minPowerLevel;
              return (
                <button
                  key={b.id}
                  disabled={disabled}
                  onClick={() => handleSelectBrawler(b.id)}
                  className={`relative flex flex-col items-center gap-1.5 rounded-xl border p-2 transition ${
                    disabled
                      ? 'cursor-not-allowed border-slate-800 bg-slate-900/30 opacity-35 grayscale'
                      : 'border-slate-700/80 bg-slate-900/70 hover:border-blue-400 hover:bg-slate-800'
                  } ${!disabled && underLeveled ? 'opacity-50' : ''}`}
                >
                  {power !== undefined && (
                    <span
                      className={`absolute right-1 top-1 rounded px-1 py-0.5 text-[9px] font-black leading-none ${powerBadgeClass(power)}`}
                    >
                      P{power}
                    </span>
                  )}
                  <BrawlerAvatar brawlerId={b.id} name={b.name} size="sm" />
                  <span className="truncate w-full text-center text-[11px] font-bold text-slate-200">
                    {b.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </main>

      <FooterDisclaimer />
    </div>
  );
}
