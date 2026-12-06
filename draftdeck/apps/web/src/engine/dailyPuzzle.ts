import type {
  BrawlerStaticMeta,
  DraftState,
  GameModeId,
  MapStaticMeta,
  MetaSnapshot,
  ReasonTag,
  Recommendation,
} from '../types/draft';
import { getCurrentPickContext, recommendPicks } from './scorer';

/** Daily puzzles rotate on UTC midnight so shared scorecards match worldwide. */
const PUZZLE_EPOCH_UTC = Date.UTC(2026, 0, 1);
const ENEMY_META_POOL = 20;
const TOP_CHOICES = 3;

export type PuzzleResultTier = 'EXACT' | 'TOP3' | 'MISS';

export interface DailyPuzzlePick {
  brawlerId: number;
  name: string;
}

export interface DailyPuzzleChoice {
  brawlerId: number;
  name: string;
  /** Engine FIT score, 0–100. */
  score: number;
  reasons: ReasonTag[];
  explanation: string;
}

export interface DailyPuzzle {
  dateKey: string;
  puzzleNumber: number;
  mapId: number;
  mapName: string;
  mode: GameModeId;
  slot: 6;
  prompt: string;
  state: DraftState;
  bluePicks: DailyPuzzlePick[];
  redPicks: DailyPuzzlePick[];
  answer: DailyPuzzleChoice;
  topChoices: DailyPuzzleChoice[];
}

export interface PuzzleGuess {
  brawlerId: number;
  name: string;
}

function parseDateKey(dateKey: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));

  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

/** Returns the UTC calendar date (`YYYY-MM-DD`) for a timestamp. */
export function getUtcDateKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPuzzleNumber(dateKey: string): number {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return 1;

  const utc = Date.UTC(parsed.year, parsed.month - 1, parsed.day);
  return Math.max(1, Math.floor((utc - PUZZLE_EPOCH_UTC) / 86_400_000) + 1);
}

/** FNV-1a: small, fast, stable across browsers (no Math.random). */
function hashDateKey(dateKey: string): number {
  let hash = 2166136261;
  for (let index = 0; index < dateKey.length; index += 1) {
    hash ^= dateKey.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    const current = copy[index]!;
    copy[index] = copy[swap]!;
    copy[swap] = current;
  }
  return copy;
}

function buildExplanation(rec: Recommendation, mapName: string): string {
  const positives = rec.reasons
    .filter((reason) => reason.impact === 'POSITIVE')
    .slice(0, 2)
    .map((reason) => reason.label);

  if (positives.length === 0) {
    return `Highest overall engine fit on ${mapName}.`;
  }

  return `${positives.join(' + ')} gives it the highest engine fit on ${mapName}.`;
}

function toChoice(
  rec: Recommendation,
  brawlers: Record<number, BrawlerStaticMeta>,
  mapName: string
): DailyPuzzleChoice {
  const brawler = brawlers[rec.brawlerId]!;
  return {
    brawlerId: brawler.id,
    name: brawler.name,
    score: rec.score,
    reasons: rec.reasons,
    explanation: buildExplanation(rec, mapName),
  };
}

function toPick(
  brawlerId: number,
  brawlers: Record<number, BrawlerStaticMeta>
): DailyPuzzlePick {
  return {
    brawlerId,
    name: brawlers[brawlerId]?.name ?? 'Unknown',
  };
}

/**
 * Builds the deterministic daily puzzle for a UTC date.
 *
 * Scenario: the user is Blue with the final pick (slot 6) after five locked picks.
 * Enemies are drawn from the map's strongest meta picks so the best answer is usually
 * a counter, and the answer is always the current engine's #1 recommendation.
 *
 * Pure: no DOM, no network, no `Math.random`.
 */
export function getDailyPuzzle(
  dateKey: string,
  snapshot: MetaSnapshot,
  brawlers: Record<number, BrawlerStaticMeta>,
  maps: Record<number, MapStaticMeta>
): DailyPuzzle | null {
  const parsed = parseDateKey(dateKey);
  if (!parsed) return null;

  const rng = mulberry32(hashDateKey(dateKey));

  const mapIds = Object.keys(snapshot.mapMeta)
    .map(Number)
    .filter(
      (mapId) =>
        Number.isSafeInteger(mapId) &&
        Boolean(maps[mapId]) &&
        (snapshot.mapMeta[String(mapId)]?.HIGH?.length ?? 0) >= 6
    )
    .sort((a, b) => a - b);

  if (mapIds.length === 0) return null;

  const mapId = mapIds[Math.floor(rng() * mapIds.length)]!;
  const map = maps[mapId]!;
  const stats = snapshot.mapMeta[String(mapId)]!.HIGH.filter((stat) =>
    Boolean(brawlers[stat.brawlerId])
  );

  if (stats.length < 6) return null;

  const byMeta = [...stats].sort(
    (a, b) => b.winRate - a.winRate || a.brawlerId - b.brawlerId
  );
  const enemyPool = byMeta.slice(0, Math.min(ENEMY_META_POOL, byMeta.length));
  const redPicks = shuffle(enemyPool, rng)
    .slice(0, 3)
    .map((stat) => stat.brawlerId);

  const bluePool = shuffle(
    stats.filter((stat) => !redPicks.includes(stat.brawlerId)),
    rng
  );
  const bluePicks = bluePool.slice(0, 2).map((stat) => stat.brawlerId);

  if (bluePicks.length < 2 || redPicks.length < 3) return null;

  const state: DraftState = {
    mapId,
    format: 'RANKED_1221',
    firstPickTeam: 'RED', // Snake order [R,B,B,R,R,B] -> slot 6 belongs to Blue.
    rankTier: 'HIGH',
    preferredPlaystyles: [],
    minPowerLevel: 11,
    hideUnderleveled: false,
    blueBans: [],
    redBans: [],
    bluePicks,
    redPicks,
    globalBans: [],
  };

  const context = getCurrentPickContext(state);
  if (context.slot !== 6 || context.activeTeam !== 'BLUE') return null;

  const recommendations = recommendPicks(state, snapshot, brawlers, maps);
  if (recommendations.length === 0) return null;

  const topChoices = recommendations
    .slice(0, TOP_CHOICES)
    .map((rec) => toChoice(rec, brawlers, map.name));

  return {
    dateKey,
    puzzleNumber: getPuzzleNumber(dateKey),
    mapId,
    mapName: map.name,
    mode: map.mode,
    slot: 6,
    prompt: `Slot 6 Last Pick on ${map.name} — pick the highest-scoring counter.`,
    state,
    bluePicks: bluePicks.map((id) => toPick(id, brawlers)),
    redPicks: redPicks.map((id) => toPick(id, brawlers)),
    answer: topChoices[0]!,
    topChoices,
  };
}

/** Grades a guess against the engine's top picks. */
export function getPuzzleResultTier(
  puzzle: DailyPuzzle,
  guessBrawlerId: number
): PuzzleResultTier {
  if (guessBrawlerId === puzzle.answer.brawlerId) return 'EXACT';
  if (puzzle.topChoices.some((choice) => choice.brawlerId === guessBrawlerId)) {
    return 'TOP3';
  }
  return 'MISS';
}

const RESULT_EMOJI: Record<PuzzleResultTier, string> = {
  EXACT: '🟩',
  TOP3: '🟨',
  MISS: '🟥',
};

/**
 * Builds a compact, Wordle-style scorecard suitable for Discord.
 * Pure: the caller supplies the share URL so this stays testable.
 */
export function buildPuzzleShareText(
  puzzle: DailyPuzzle,
  guess: PuzzleGuess,
  shareUrl: string
): string {
  const tier = getPuzzleResultTier(puzzle, guess.brawlerId);
  const guessChoice = puzzle.topChoices.find(
    (choice) => choice.brawlerId === guess.brawlerId
  );
  const scoreSuffix = guessChoice ? ` (${guessChoice.score}% fit)` : '';

  const blueBlocks = '🟦'.repeat(puzzle.bluePicks.length);
  const redBlocks = '🟥'.repeat(puzzle.redPicks.length);

  const answerReason =
    puzzle.answer.reasons.find((reason) => reason.impact === 'POSITIVE')?.label ??
    'Top engine FIT';
  const answerLine =
    tier === 'EXACT'
      ? `🎯 ${puzzle.answer.name} (${puzzle.answer.score}% fit) — ${answerReason}`
      : `🎯 Best: ${puzzle.answer.name} (${puzzle.answer.score}% fit) — ${answerReason}`;

  const lines = [
    `DraftDeck Daily #${puzzle.puzzleNumber} — ${puzzle.mapName}`,
    `${blueBlocks} vs ${redBlocks} · Slot ${puzzle.slot} last pick`,
    `${RESULT_EMOJI[tier]} ${guess.name}${scoreSuffix}`,
    answerLine,
  ];

  if (shareUrl.trim()) lines.push(shareUrl.trim());

  return lines.join('\n');
}
