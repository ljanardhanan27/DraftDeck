import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Copy,
  MapPin,
  Sparkles,
  Target,
  Trophy,
} from 'lucide-react';
import type { PuzzleResultTier } from '../engine/dailyPuzzle';
import {
  buildPuzzleShareText,
  getDailyPuzzle,
  getPuzzleResultTier,
  getUtcDateKey,
} from '../engine/dailyPuzzle';
import type { BrawlerStaticMeta, MapStaticMeta, MetaSnapshot } from '../types/draft';
import { BrawlerAvatar } from './BrawlerAvatar';

interface DailyPuzzlePanelProps {
  snapshot: MetaSnapshot | null;
  brawlers: Record<number, BrawlerStaticMeta>;
  brawlerList: BrawlerStaticMeta[];
  maps: Record<number, MapStaticMeta>;
  onBackToBoard: () => void;
}

const RESULT_STYLES: Record<
  PuzzleResultTier,
  { title: string; detail: string; badge: string; card: string }
> = {
  EXACT: {
    title: 'Exact pick!',
    detail: "You found the engine's #1 answer.",
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40',
    card: 'border-emerald-400/40 bg-emerald-500/10',
  },
  TOP3: {
    title: 'Top-3 answer',
    detail: 'Close — this was one of the engine’s top three picks.',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-400/40',
    card: 'border-amber-400/40 bg-amber-500/10',
  },
  MISS: {
    title: 'Missed the top pick',
    detail: 'The engine favored a different answer today.',
    badge: 'bg-red-500/15 text-red-300 border-red-400/40',
    card: 'border-red-400/40 bg-red-500/10',
  },
};

function PickPill({
  brawlerId,
  name,
}: {
  brawlerId: number;
  name: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/70 px-2 py-1.5">
      <BrawlerAvatar brawlerId={brawlerId} name={name} size="sm" />
      <span className="truncate text-xs font-bold text-slate-200">{name}</span>
    </div>
  );
}

export function DailyPuzzlePanel({
  snapshot,
  brawlers,
  brawlerList,
  maps,
  onBackToBoard,
}: DailyPuzzlePanelProps) {
  const [dateKey, setDateKey] = useState(() => getUtcDateKey(new Date()));
  const [query, setQuery] = useState('');
  const [guessId, setGuessId] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setDateKey(getUtcDateKey(new Date())), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const puzzle = useMemo(
    () =>
      snapshot
        ? getDailyPuzzle(dateKey, snapshot, brawlers, maps)
        : null,
    [snapshot, dateKey, brawlers, maps]
  );

  useEffect(() => {
    if (!puzzle) {
      setGuessId(null);
      return;
    }

    try {
      const stored = window.localStorage.getItem(`draftdeck:daily:${puzzle.dateKey}`);
      const parsed = stored === null ? null : Number(stored);
      setGuessId(
        parsed !== null && Number.isSafeInteger(parsed) && brawlers[parsed]
          ? parsed
          : null
      );
    } catch {
      setGuessId(null);
    }
  }, [puzzle, brawlers]);

  const pickedIds = useMemo(
    () =>
      new Set(
        puzzle ? [...puzzle.state.bluePicks, ...puzzle.state.redPicks] : []
      ),
    [puzzle]
  );

  const filteredBrawlers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return brawlerList.filter((brawler) => {
      if (pickedIds.has(brawler.id)) return false;
      if (needle && !brawler.name.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [brawlerList, pickedIds, query]);

  const guessBrawler = guessId !== null ? brawlers[guessId] : undefined;
  const tier =
    puzzle && guessId !== null ? getPuzzleResultTier(puzzle, guessId) : null;
  const guessChoice =
    puzzle && guessId !== null
      ? puzzle.topChoices.find((choice) => choice.brawlerId === guessId)
      : undefined;

  function lockGuess(brawlerId: number) {
    if (!puzzle || guessId !== null) return;
    setGuessId(brawlerId);

    try {
      window.localStorage.setItem(
        `draftdeck:daily:${puzzle.dateKey}`,
        String(brawlerId)
      );
    } catch {
      // Storage can be disabled; the in-memory guess still works.
    }
  }

  async function copyScorecard() {
    if (!puzzle || guessId === null || !guessBrawler) return;

    const text = buildPuzzleShareText(
      puzzle,
      { brawlerId: guessId, name: guessBrawler.name },
      `${window.location.origin}/puzzle`
    );

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      window.prompt('Copy your DraftDeck scorecard:', text);
    }
  }

  if (!snapshot) {
    return (
      <section className="rounded-2xl border border-slate-700 bg-[#131C31] p-6 text-center">
        <p className="text-sm font-bold text-slate-300">Loading today’s puzzle…</p>
      </section>
    );
  }

  if (!puzzle) {
    return (
      <section className="rounded-2xl border border-slate-700 bg-[#131C31] p-6 text-center">
        <p className="text-sm font-bold text-slate-300">
          The daily puzzle is unavailable right now. Please try again later.
        </p>
      </section>
    );
  }

  const result = tier ? RESULT_STYLES[tier] : null;

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-700 bg-[#131C31] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-amber-400">
              <CalendarDays className="h-3.5 w-3.5" /> Daily Draft Puzzle
            </p>
            <h2 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-black text-white">
              #{puzzle.puzzleNumber}
              <span className="text-slate-500">·</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-5 w-5 text-blue-400" /> {puzzle.mapName}
              </span>
            </h2>
            <p className="mt-1 max-w-2xl text-sm font-semibold text-slate-300">
              {puzzle.prompt}
            </p>
          </div>

          <div className="rounded-xl border border-slate-700 bg-slate-900/70 px-3 py-2 text-right">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
              Resets 00:00 UTC
            </p>
            <p className="text-xs font-bold text-slate-300">{puzzle.dateKey}</p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-3">
            <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-blue-300">
              Your team (Blue) — 2 locked
            </p>
            <div className="grid grid-cols-2 gap-2">
              {puzzle.bluePicks.map((pick) => (
                <PickPill
                  key={pick.brawlerId}
                  brawlerId={pick.brawlerId}
                  name={pick.name}
                />
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-3">
            <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-red-300">
              Enemy (Red) — 3 locked
            </p>
            <div className="grid grid-cols-3 gap-2">
              {puzzle.redPicks.map((pick) => (
                <PickPill
                  key={pick.brawlerId}
                  brawlerId={pick.brawlerId}
                  name={pick.name}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {guessId === null || !result ? (
        <section className="rounded-2xl border border-slate-700 bg-[#131C31] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-black uppercase tracking-wider text-white">
              <Target className="h-4 w-4 text-blue-400" /> Lock your last pick
            </h3>
            <span className="text-[11px] font-bold text-slate-400">
              {filteredBrawlers.length} available
            </span>
          </div>

          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search your answer…"
            aria-label="Search puzzle brawlers"
            className="mb-3 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
          />

          <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-6 md:grid-cols-8">
            {filteredBrawlers.map((brawler) => (
              <button
                key={brawler.id}
                type="button"
                onClick={() => lockGuess(brawler.id)}
                className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/70 p-2 transition hover:border-blue-400 hover:bg-slate-800"
              >
                <BrawlerAvatar brawlerId={brawler.id} name={brawler.name} size="sm" />
                <span className="w-full truncate text-center text-[11px] font-bold text-slate-200">
                  {brawler.name}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section
          className={`space-y-4 rounded-2xl border p-4 ${result.card}`}
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-black uppercase tracking-wide ${result.badge}`}
              >
                <Trophy className="h-3.5 w-3.5" /> {result.title}
              </span>
              <p className="mt-1 text-sm font-semibold text-slate-200">
                {result.detail}
              </p>
            </div>

            <button
              type="button"
              onClick={() => void copyScorecard()}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                copied
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-600 bg-slate-900/80 text-slate-200 hover:bg-slate-800'
              }`}
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Copied!
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy Scorecard
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400">
                <Target className="h-3.5 w-3.5" /> Your pick
              </p>
              <div className="flex items-center gap-3">
                <BrawlerAvatar
                  brawlerId={guessBrawler!.id}
                  name={guessBrawler!.name}
                  size="md"
                />
                <div>
                  <p className="text-base font-black text-white">{guessBrawler!.name}</p>
                  <p className="text-xs font-semibold text-slate-400">
                    {guessChoice
                      ? `${guessChoice.score}% engine fit`
                      : 'Outside the engine’s top 3'}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-amber-400/40 bg-amber-500/5 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-amber-300">
                <Sparkles className="h-3.5 w-3.5" /> #1 engine pick
              </p>
              <div className="flex items-center gap-3">
                <BrawlerAvatar
                  brawlerId={puzzle.answer.brawlerId}
                  name={puzzle.answer.name}
                  size="md"
                />
                <div>
                  <p className="text-base font-black text-white">{puzzle.answer.name}</p>
                  <p className="text-xs font-semibold text-amber-200/90">
                    {puzzle.answer.score}% engine fit
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
            <p className="text-sm font-semibold text-slate-200">
              {puzzle.answer.explanation}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {puzzle.answer.reasons.map((reason, index) => (
                <span
                  key={`${reason.label}-${index}`}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    reason.impact === 'POSITIVE'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : reason.impact === 'NEGATIVE'
                        ? 'bg-red-500/15 text-red-300'
                        : 'bg-slate-700/50 text-slate-300'
                  }`}
                >
                  {reason.label}
                </span>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-slate-400">
              Engine top 3
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {puzzle.topChoices.map((choice, index) => (
                <div
                  key={choice.brawlerId}
                  className="flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/60 p-2"
                >
                  <span className="w-4 text-center text-xs font-black text-slate-500">
                    {index + 1}
                  </span>
                  <BrawlerAvatar
                    brawlerId={choice.brawlerId}
                    name={choice.name}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-white">{choice.name}</p>
                    <p className="text-[10px] font-semibold text-slate-400">
                      {choice.score}% fit
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold text-slate-400">
              A new puzzle unlocks at 00:00 UTC.
            </p>
            <button
              type="button"
              onClick={onBackToBoard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-900/80 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Draft Board
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
