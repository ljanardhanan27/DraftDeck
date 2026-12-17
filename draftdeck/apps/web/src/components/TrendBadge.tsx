import type { TrendTag } from '../engine/trendAnalyzer';

interface TrendBadgeProps {
  trend: TrendTag;
  className?: string;
}

const TREND_STYLES: Record<TrendTag, { bg: string; text: string; icon: string; label: string }> = {
  RISING_WR: { bg: 'bg-green-100', text: 'text-green-800', icon: '📈', label: 'Rising WR' },
  RISING_PR: { bg: 'bg-blue-100', text: 'text-blue-800', icon: '📈', label: 'Rising PR' },
  FALLING_WR: { bg: 'bg-red-100', text: 'text-red-800', icon: '📉', label: 'Falling WR' },
  FALLING_PR: { bg: 'bg-orange-100', text: 'text-orange-800', icon: '📉', label: 'Falling PR' },
  META_DEFINING: { bg: 'bg-amber-100', text: 'text-amber-800', icon: '🔥', label: 'Meta Defining' },
  STABLE: { bg: 'bg-gray-100', text: 'text-gray-600', icon: '➖', label: 'Stable' },
};

export function TrendBadge({ trend, className = '' }: TrendBadgeProps) {
  const style = TREND_STYLES[trend] ?? TREND_STYLES.STABLE;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${style.bg} ${style.text} ${className}`}
      title={style.label}
    >
      <span aria-hidden="true">{style.icon}</span>
      <span>{style.label}</span>
    </span>
  );
}

/** Small dot indicator for compact spaces (e.g., in brawler cards) */
export function TrendDot({ trend, className = '' }: TrendBadgeProps) {
  const colors: Record<TrendTag, string> = {
    RISING_WR: 'bg-green-500',
    RISING_PR: 'bg-blue-500',
    FALLING_WR: 'bg-red-500',
    FALLING_PR: 'bg-orange-500',
    META_DEFINING: 'bg-amber-500',
    STABLE: 'bg-gray-400',
  };

  return (
    <span
      className={`w-2 h-2 rounded-full ${colors[trend] ?? colors.STABLE} ${className}`}
      title={TREND_STYLES[trend]?.label ?? 'Stable'}
    />
  );
}