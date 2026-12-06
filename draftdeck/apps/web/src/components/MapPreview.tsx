import { useEffect, useState } from 'react';
import { Map as MapIcon, Maximize2, X } from 'lucide-react';
import type { MapStaticMeta } from '../types/draft';

const MODE_LABELS: Record<string, string> = {
  gemGrab: 'Gem Grab',
  brawlBall: 'Brawl Ball',
  heist: 'Heist',
  bounty: 'Bounty',
  knockout: 'Knockout',
  hotZone: 'Hot Zone',
};

interface MapImageProps {
  mapId: number;
  name: string;
  className?: string;
}

/** Map thumbnail from the Brawlify CDN with a graceful text fallback. */
function MapImage({ mapId, name, className = '' }: MapImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [mapId]);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1 bg-slate-900 text-slate-400 ${className}`}
        role="img"
        aria-label={`${name} map preview unavailable`}
      >
        <MapIcon className="h-6 w-6" />
        <span className="px-2 text-center text-[10px] font-bold uppercase tracking-wide">
          {name}
        </span>
      </div>
    );
  }

  return (
    <img
      src={`https://cdn.brawlify.com/maps/regular/${mapId}.png`}
      alt={`${name} map layout`}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}

interface ModeBadgeProps {
  mode: string;
}

/** Game mode icon from the Brawlify CDN with a text fallback. */
function ModeBadge({ mode }: ModeBadgeProps) {
  const [failed, setFailed] = useState(false);
  const label = MODE_LABELS[mode] ?? mode;

  useEffect(() => {
    setFailed(false);
  }, [mode]);

  if (failed) {
    return (
      <span className="rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-slate-200">
        {label}
      </span>
    );
  }

  return (
    <img
      src={`https://cdn.brawlify.com/game-modes/regular/${mode}.png`}
      alt={label}
      title={label}
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-5 w-auto max-w-[84px] object-contain"
    />
  );
}

interface MapThumbnailProps {
  map: MapStaticMeta;
  onExpand: () => void;
}

export function MapThumbnail({ map, onExpand }: MapThumbnailProps) {
  return (
    <button
      type="button"
      onClick={onExpand}
      aria-label={`Inspect ${map.name} map`}
      className="group relative w-full overflow-hidden rounded-xl border border-slate-700 bg-slate-900"
    >
      <MapImage mapId={map.id} name={map.name} className="h-24 w-full opacity-90 transition group-hover:opacity-100" />
      <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/10 to-transparent" />
      <span className="absolute right-1.5 top-1.5">
        <ModeBadge mode={map.mode} />
      </span>
      <span className="absolute bottom-1.5 left-2 inline-flex items-center gap-1 text-[10px] font-bold text-slate-200">
        <Maximize2 className="h-3 w-3" /> Tap to inspect
      </span>
    </button>
  );
}

interface TraitBarProps {
  label: string;
  value: number;
  colorClass: string;
}

function TraitBar({ label, value, colorClass }: TraitBarProps) {
  return (
    <div>
      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
        <span>{label}</span>
        <span>{value}/5</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full rounded-full ${colorClass}`}
          style={{ width: `${(value / 5) * 100}%` }}
        />
      </div>
    </div>
  );
}

interface MapPreviewDrawerProps {
  map: MapStaticMeta | null;
  onClose: () => void;
}

export function MapPreviewDrawer({ map, onClose }: MapPreviewDrawerProps) {
  useEffect(() => {
    if (!map) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [map, onClose]);

  if (!map) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/75 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${map.name} map preview`}
      onClick={onClose}
    >
      <div
        className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-slate-700 bg-[#131C31] p-4 shadow-2xl sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ModeBadge mode={map.mode} />
              <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                {MODE_LABELS[map.mode] ?? map.mode}
              </span>
            </div>
            <h2 className="text-xl font-black text-white">{map.name}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close map preview"
            className="rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <MapImage
          mapId={map.id}
          name={map.name}
          className="max-h-[58vh] w-full rounded-xl border border-slate-700"
        />

        <div className="mt-4 grid grid-cols-2 gap-3">
          <TraitBar label="Openness" value={map.traits.openness} colorClass="bg-sky-400" />
          <TraitBar label="Bush density" value={map.traits.bushDensity} colorClass="bg-emerald-400" />
          <TraitBar label="Wall density" value={map.traits.wallDensity} colorClass="bg-amber-400" />
          <TraitBar label="Water presence" value={map.traits.waterPresence} colorClass="bg-blue-400" />
        </div>

        <p className="mt-3 text-[11px] text-slate-400">
          Inspect bush and wall layouts before locking your draft. Press Esc or tap outside to
          close.
        </p>
      </div>
    </div>
  );
}
