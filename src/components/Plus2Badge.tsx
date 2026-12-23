export type Plus2BadgeSize = 'hero' | 'hero-sm' | 'sm' | 'xs';

interface Plus2BadgeProps {
  size?: Plus2BadgeSize;
  className?: string;
}

const SIZE_CLASSES: Record<Plus2BadgeSize, string> = {
  hero: 'h-[40px] sm:h-[52px] xl:h-[56px] px-2.5 sm:px-3 rounded-[9px] sm:rounded-[11px] text-[20px] sm:text-[28px] xl:text-[30px] font-bold tracking-tight',
  'hero-sm': 'h-9 px-2 rounded-lg text-base font-bold tracking-tight',
  sm: 'px-1.5 py-[2px] rounded-[5px] text-[10px] font-bold',
  xs: 'px-1 py-[2px] rounded-[4px] text-[9px] font-bold',
};

/**
 * Acubemy-style `+2` penalty badge in warm dark burnt-orange
 * (replaces glaring bright yellow and raw trailing `+` suffix).
 */
export function Plus2Badge({ size = 'xs', className = '' }: Plus2BadgeProps) {
  return (
    <span
      data-testid="plus2-badge"
      className={`inline-flex items-center justify-center shrink-0 font-mono-tabular leading-none bg-[#B8500B] border border-[#E67E22]/40 text-white select-none ${SIZE_CLASSES[size]} ${className}`}
    >
      +2
    </span>
  );
}
