import { Info } from 'lucide-react';
import type { PhaseQualityTag } from '../../modules/storage-backup';
import { QUALITY_META } from './solveAnalysisUtils';

export function QualityBadge({
  tag,
  hasRecommendation,
}: {
  tag?: PhaseQualityTag;
  hasRecommendation?: boolean;
}) {
  if (!tag || tag === 'neutral') {
    if (!hasRecommendation) return null;
    return (
      <span
        aria-label="Có công thức đề xuất"
        className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[var(--color-border-strong)] text-[var(--color-muted-foreground)]"
      >
        <Info className="h-3.5 w-3.5" />
      </span>
    );
  }
  const meta = QUALITY_META[tag];
  const Icon = meta.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono-tabular text-[10px] font-bold uppercase tracking-wide ${meta.pillCls}`}
    >
      <Icon className="h-3 w-3 shrink-0" />
      <span>{meta.label}</span>
    </span>
  );
}

export function F2lSlotColorIcon({ colors }: { colors?: [string, string] }) {
  const [c1, c2] = colors ?? ['#22C55E', '#F97316'];
  const clipId = `slot-clip-${c1.replace('#', '')}-${c2.replace('#', '')}`;
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" className="shrink-0" aria-hidden="true">
      <clipPath id={clipId}>
        <rect x="1" y="1" width="14" height="14" rx="3" />
      </clipPath>
      <g clipPath={`url(#${clipId})`}>
        <polygon points="0,0 16,0 16,16" fill={c2} />
        <polygon points="0,0 0,16 16,16" fill={c1} />
        <line x1="0" y1="0" x2="16" y2="16" stroke="#131619" strokeWidth="1.5" />
      </g>
    </svg>
  );
}
