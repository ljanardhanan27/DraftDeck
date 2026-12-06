import { useMemo } from 'react';
import { BarChart3, RefreshCw, Swords, TrendingUp, UserRound } from 'lucide-react';
import { gradeBattles, summarizeBattleReviews, type BattleReview, type DraftGrade } from '../engine/battleGrader';
import { recommendUpgrades } from '../engine/upgradeAdvisor';
import { usePlayerBattles } from '../hooks/usePlayerBattles';
import { buildDemoBattles } from '../lib/demoBattles';
import type {
  BrawlerStaticMeta,
  MapStaticMeta,
  MetaSnapshot,
  ModelWeightsJSON,
  NormalizedBattle,
  PlayerProfile,
} from '../types/draft';
import { BrawlerAvatar } from './BrawlerAvatar';

interface StatsReviewPanelProps {
  profile: PlayerProfile | null;
  snapshot: MetaSnapshot | null;
  weights: ModelWeightsJSON | null;
  brawlers: Record<number, BrawlerStaticMeta>;
  maps: Record<number, MapStaticMeta>;
  playerLoading: boolean;
  playerError: string | null;
  onGoToBoard: () => void;
  onLoadDemo: () => void;
}

const GRADE_STYLES: Record<DraftGrade, string> = {
  S: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300',
  A: 'border-blue-400/50 bg-blue-500/15 text-blue-300',
  B: 'border-slate-500/60 bg-slate-500/15 text-slate-200',
  C: 'border-amber-400/50 bg-amber-500/15 text-amber-300',
  D: 'border-red-400/50 bg-red-500/15 text-red-300',
};

const RESULT_STYLES: Record<NormalizedBattle['result'], string> = {
  victory: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300',
  defeat: 'border-red-400/40 bg-red-500/15 text-red-300',
  draw: 'border-slate-500/50 bg-slate-500/15 text-slate-300',
};

const RESULT_LABELS: Record<NormalizedBattle['result'], string> = {
  victory: 'Victory',
  defeat: 'Defeat',
  draw: 'Draw',
};

const MODE_LABELS: Record<string, string> = {
  gemGrab: 'Gem Grab',
  brawlBall: 'Brawl Ball',
  heist: 'Heist',
  bounty: 'Bounty',
  knockout: 'Knockout',
  hotZone: 'Hot Zone',
};

function isDemoTag(tag: string | undefined): boolean {
  return Boolean(tag && tag.replace(/^#/, '').toUpperCase() === 'DEMO');
}

function signedPercent(delta: number): string {
  return `${delta > 0 ? '+' : ''}${delta}%`;
}

function formatBattleTime(value: string | null): string {
  if (!value) return 'Unknown date';

  const compact = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  const iso = compact
    ? `${compact[1]}-${compact[2]}-${compact[3]}T${compact[4]}:${compact[5]}:${compact[6]}Z`
    : value;
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function nameOf(
  brawlerId: number,
  brawlers: Record<number, BrawlerStaticMeta>
): string {
  return brawlers[brawlerId]?.name ?? `#${brawlerId}`;
}

function DeltaPill({ delta }: { delta: number }) {
  return (
    <span
      className={`shrink-0 self-center rounded-lg border px-2 py-1 text-sm font-black ${
        delta >= 0
          ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300'
          : 'border-red-400/40 bg-red-500/10 text-red-300'
      }`}
    >
      {signedPercent(delta)}
    </span>
  );
}

function ReviewCard({
  review,
  brawlers,
}: {
  review: BattleReview;
  brawlers: Record<number, BrawlerStaticMeta>;
}) {
  return (
    <article className="rounded-xl border border-slate-700/80 bg-slate-900/60 p-3">
      <div className="flex gap-3">
        <div
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${GRADE_STYLES[review.grade]}`}
          title={`Draft grade ${review.grade}`}
        >
          <span className="text-xl font-black">{review.grade}</span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm font-black text-white">{review.mapName}</p>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-400">
              {MODE_LABELS[review.mode] ?? review.mode}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide ${RESULT_STYLES[review.result]}`}
            >
              {RESULT_LABELS[review.result]}
            </span>
            <span className="text-[10px] font-semibold text-slate-500">
              {formatBattleTime(review.battleTime)}
            </span>
          </div>

          <p className="mt-1 text-xs font-semibold text-slate-300">{review.insight}</p>

          {review.resultMismatch && (
            <p className="mt-1 text-[10px] font-bold text-amber-300">
              Draft grade and result disagreed — that is game variance, not a grading error.
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-1">
            {review.bluePicks.map((brawlerId, index) => (
              <BrawlerAvatar
                key={`blue-${brawlerId}-${index}`}
                brawlerId={brawlerId}
                name={nameOf(brawlerId, brawlers)}
                size="sm"
              />
            ))}
            <span className="px-1 text-[10px] font-black uppercase text-slate-600">vs</span>
            {review.redPicks.map((brawlerId, index) => (
              <BrawlerAvatar
                key={`red-${brawlerId}-${index}`}
                brawlerId={brawlerId}
                name={nameOf(brawlerId, brawlers)}
                size="sm"
              />
            ))}
          </div>
        </div>

        <DeltaPill delta={review.delta} />
      </div>
    </article>
  );
}

export function StatsReviewPanel({
  profile,
  snapshot,
  weights,
  brawlers,
  maps,
  playerLoading,
  playerError,
  onGoToBoard,
  onLoadDemo,
}: StatsReviewPanelProps) {
  const isDemo = isDemoTag(profile?.tag);
  const {
    battles: fetchedBattles,
    loading: battlesLoading,
    error: battlesError,
    refresh,
  } = usePlayerBattles(isDemo ? null : profile?.tag ?? null);

  const demoBattles = useMemo(
    () => (isDemo && snapshot ? buildDemoBattles(snapshot, maps) : []),
    [isDemo, snapshot, maps]
  );

  const battles = isDemo ? demoBattles : fetchedBattles;

  const reviews = useMemo(
    () =>
      snapshot
        ? gradeBattles(battles, snapshot, weights, brawlers, maps, 20)
        : [],
    [battles, snapshot, weights, brawlers, maps]
  );

  const summary = useMemo(() => summarizeBattleReviews(reviews), [reviews]);

  const upgrades = useMemo(
    () =>
      profile && snapshot
        ? recommendUpgrades(profile, snapshot, brawlers, maps, 5)
        : [],
    [profile, snapshot, brawlers, maps]
  );

  const maxUnlocked = upgrades[0]?.mapsUnlocked ?? 1;
  const unsupportedCount = Math.max(0, battles.length - reviews.length);
  const loading = playerLoading || battlesLoading || (!snapshot && Boolean(profile));

  if (!profile) {
    return (
      <section className="rounded-2xl border border-slate-700 bg-[#131C31] p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600/15 text-blue-300">
          <UserRound className="h-6 w-6" />
        </div>
        <h2 className="mt-3 text-xl font-black text-white">Load a player to review your drafts</h2>
        <p className="mx-auto mt-1 max-w-md text-sm font-semibold text-slate-400">
          Enter your in-game tag in the player bar above, or explore the review tab with the demo
          roster.
        </p>

        {playerError && (
          <p className="mx-auto mt-3 max-w-md rounded-lg bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300">
            {playerError}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={onLoadDemo}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500"
          >
            Load Demo Profile
          </button>
          <button
            type="button"
            onClick={onGoToBoard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
          >
            <Swords className="h-3.5 w-3.5" /> Open Draft Board
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-700 bg-gradient-to-br from-slate-900 to-[#131C31] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-blue-300">
              <BarChart3 className="h-3.5 w-3.5" /> My Stats &amp; Review
            </p>
            <h2 className="mt-1 text-2xl font-black text-white">{profile.name}</h2>
            <p className="mt-1 text-sm font-semibold text-slate-300">
              Last {reviews.length} supported Ranked 3v3 match
              {reviews.length === 1 ? '' : 'es'} · {profile.trophies.toLocaleString()} trophies
            </p>
            <p className="mt-1 text-[11px] font-medium text-slate-500">
              Draft grades use picks only — the public battlelog does not expose bans.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isDemo && (
              <span className="rounded-full border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-amber-300">
                Demo data
              </span>
            )}
            <button
              type="button"
              onClick={refresh}
              disabled={isDemo || battlesLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-900/80 px-3 py-1.5 text-xs font-bold text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${battlesLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Matches</p>
            <p className="mt-1 text-2xl font-black text-white">{summary.games}</p>
            <p className="text-[10px] font-semibold text-slate-500">Ranked 3v3 reviewed</p>
          </div>
          <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
              Avg draft grade
            </p>
            <p className="mt-1 text-2xl font-black text-white">{summary.averageGrade ?? '—'}</p>
            <p className="text-[10px] font-semibold text-slate-500">
              {summary.averageGradePoints.toFixed(1)} / 5 points
            </p>
          </div>
          <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Record</p>
            <p className="mt-1 text-2xl font-black text-white">
              {summary.wins}–{summary.losses}
              {summary.draws > 0 ? `–${summary.draws}` : ''}
            </p>
            <p className="text-[10px] font-semibold text-slate-500">W–L{summary.draws > 0 ? '–D' : ''}</p>
          </div>
          <div className="rounded-xl border border-slate-700/80 bg-slate-900/70 p-3">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
              Avg draft edge
            </p>
            <p
              className={`mt-1 text-2xl font-black ${
                summary.averageDelta >= 0 ? 'text-emerald-300' : 'text-red-300'
              }`}
            >
              {signedPercent(summary.averageDelta)}
            </p>
            <p className="text-[10px] font-semibold text-slate-500">at draft end</p>
          </div>
        </div>

        {playerError && (
          <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300">
            {playerError}
          </p>
        )}
        {battlesError && (
          <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200">
            {battlesError}
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-slate-700 bg-[#131C31] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-white">
              Recent Draft Grades
            </h3>
            <p className="text-[11px] font-semibold text-slate-500">
              Every game is replayed through the draft engine to score the finished comp.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToBoard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-900/80 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800"
          >
            <Swords className="h-3.5 w-3.5" /> Open Draft Board
          </button>
        </div>

        {loading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="h-24 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60"
              />
            ))}
          </div>
        ) : reviews.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700 p-6 text-center">
            <p className="text-sm font-bold text-slate-300">
              {battles.length === 0
                ? 'No Ranked 3v3 matches in the recent battlelog.'
                : 'None of the recent Ranked matches used a map in the current meta snapshot.'}
            </p>
            <p className="mt-1 text-xs font-medium text-slate-500">
              {unsupportedCount > 0
                ? `${unsupportedCount} match${unsupportedCount === 1 ? '' : 'es'} skipped because the map is outside the snapshot.`
                : 'Play a few Ranked games, then hit Refresh.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {reviews.map((review) => (
              <ReviewCard key={review.matchKey} review={review} brawlers={brawlers} />
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-700 bg-[#131C31] p-4">
        <div className="mb-3 flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-emerald-300" />
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-white">
              Upgrade Priorities
            </h3>
            <p className="text-[11px] font-semibold text-slate-500">
              Owned brawlers below Power 11, ranked by active Ranked maps where they are a
              top-3 HIGH-rank S-tier pick.
            </p>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4].map((index) => (
              <div
                key={index}
                className="h-44 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60"
              />
            ))}
          </div>
        ) : upgrades.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700 p-6 text-center">
            <p className="text-sm font-bold text-slate-300">
              Every S-tier brawler in your roster is already Power 11.
            </p>
            <p className="mt-1 text-xs font-medium text-slate-500">
              Nothing left to prioritize in the current meta snapshot.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {upgrades.map((upgrade, index) => (
              <article
                key={upgrade.brawlerId}
                title={upgrade.reason}
                className="rounded-xl border border-slate-700/80 bg-slate-900/60 p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-slate-800 text-[10px] font-black text-slate-400">
                      {index + 1}
                    </span>
                    <BrawlerAvatar
                      brawlerId={upgrade.brawlerId}
                      name={upgrade.name}
                      size="sm"
                    />
                  </div>
                  <span className="rounded-full border border-emerald-400/30 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-black text-emerald-300">
                    P{upgrade.currentPower} → P11
                  </span>
                </div>

                <p className="mt-2 truncate text-sm font-black text-white">{upgrade.name}</p>
                <p className="text-[11px] font-bold text-blue-300">
                  {upgrade.mapsUnlocked} Ranked map{upgrade.mapsUnlocked === 1 ? '' : 's'} unlocked
                </p>

                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-400"
                    style={{
                      width: `${Math.max(
                        8,
                        Math.round((upgrade.mapsUnlocked / maxUnlocked) * 100)
                      )}%`,
                    }}
                  />
                </div>

                <div className="mt-2 flex flex-wrap gap-1">
                  {upgrade.mapNames.slice(0, 3).map((mapName) => (
                    <span
                      key={mapName}
                      className="max-w-full truncate rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-bold text-slate-300"
                    >
                      {mapName}
                    </span>
                  ))}
                  {upgrade.mapNames.length > 3 && (
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-bold text-slate-400">
                      +{upgrade.mapNames.length - 3}
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}

        <p className="mt-3 text-[10px] font-medium text-slate-500">
          Upgrade priorities use HIGH-rank top-3 picks on each active Ranked map in
          meta-snapshot.json. Bans do not factor into either review.
        </p>
      </section>
    </div>
  );
}
