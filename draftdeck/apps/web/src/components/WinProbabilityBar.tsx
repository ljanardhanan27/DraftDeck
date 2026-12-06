import type { WinProbabilityResult } from '../engine/winProbability';

interface WinProbabilityBarProps {
  result: WinProbabilityResult;
}

/**
 * Compact live draft advantage bar. Blue is your team; red is the enemy.
 */
export function WinProbabilityBar({ result }: WinProbabilityBarProps) {
  const { blue, red, source } = result;

  return (
    <div className="w-full">
      <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
        <span className="text-blue-300">Blue {blue}%</span>
        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-black tracking-wide text-slate-400">
          {source === 'MODEL' ? 'Stage 2 ML' : 'Heuristic'}
        </span>
        <span className="text-red-300">{red}% Red</span>
      </div>
      <div
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800"
        role="img"
        aria-label={`Live draft advantage: Blue ${blue} percent, Red ${red} percent`}
      >
        <div
          className="h-full bg-gradient-to-r from-blue-500 to-blue-400 transition-all duration-300"
          style={{ width: `${blue}%` }}
        />
        <div
          className="h-full bg-gradient-to-r from-red-400 to-red-500 transition-all duration-300"
          style={{ width: `${red}%` }}
        />
      </div>
    </div>
  );
}
