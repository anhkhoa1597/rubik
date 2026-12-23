import { type CSSProperties, useMemo, useState } from 'react';
import {
  formatMoveDisplay,
  getScrambleTokenStatuses,
  type ScrambleTokenStatus,
  type ScrambleTrackerState,
} from '../modules/cube-engine';

export interface ScrambleTokenSequenceProps {
  tracker: ScrambleTrackerState;
  interactive: boolean;
  wcaNotation: boolean;
  variant?: 'playground' | 'training';
  style?: CSSProperties;
  dimmed?: boolean;
  testId?: string;
}

interface AnimationState {
  scramble: string;
  interactive: boolean;
  animatedIndices: Set<number>;
  prevStatuses: ScrambleTokenStatus[];
}

function statusesEqual(a: readonly ScrambleTokenStatus[], b: readonly ScrambleTokenStatus[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function createInitialAnimState(
  scramble: string,
  interactive: boolean,
  statuses: ScrambleTokenStatus[],
): AnimationState {
  const animatedIndices = new Set<number>();
  if (interactive) {
    for (let i = 0; i < statuses.length; i++) {
      if (statuses[i] === 'just-done') {
        animatedIndices.add(i);
      }
    }
  }
  return {
    scramble,
    interactive,
    animatedIndices,
    prevStatuses: statuses,
  };
}

/**
 * Smooth, zero-reflow guided scramble sequence shared between Playground and Training setup.
 *
 * Motion choreography:
 * - Newly completed tokens enter `.scramble-token--completed` (bright emerald green right at
 *   1.34x scale -> smooth fade to muted gray while shrinking back to 1.0x over 680ms) and keep
 *   that class even as subsequent turns arrive so fast 5+ TPS scrambling produces a continuous
 *   green-to-gray cascading wave without cutting off mid-animation.
 * - Tokens already completed prior to mount (e.g. returning after red wrong-turn recovery) use
 *   `.scramble-token--done-settled` (calm muted gray at 1.0x) so they never re-flash green.
 * - The next active token smoothly scales up (1.0x -> 1.34x) and brightens to white over 320ms.
 * - Half-turned double moves (first 90° of R2/U2/...) pulse into warm gold.
 */
export function ScrambleTokenSequence({
  tracker,
  interactive,
  wcaNotation,
  variant = 'playground',
  style,
  dimmed = false,
  testId,
}: ScrambleTokenSequenceProps) {
  const statuses = useMemo(() => getScrambleTokenStatuses(tracker), [tracker]);

  const [animState, setAnimState] = useState<AnimationState>(() =>
    createInitialAnimState(tracker.scramble, interactive, statuses),
  );

  let effectiveAnimated = animState.animatedIndices;
  if (animState.scramble !== tracker.scramble || animState.interactive !== interactive) {
    const resetState = createInitialAnimState(tracker.scramble, interactive, statuses);
    effectiveAnimated = resetState.animatedIndices;
    setAnimState(resetState);
  } else if (!statusesEqual(animState.prevStatuses, statuses)) {
    const nextAnimated = new Set(animState.animatedIndices);
    if (interactive) {
      for (let i = 0; i < statuses.length; i++) {
        const curr = statuses[i] ?? 'pending';
        const prev = animState.prevStatuses[i] ?? 'pending';
        if (curr === 'just-done' || (curr === 'done' && prev !== 'done' && prev !== 'just-done')) {
          nextAnimated.add(i);
        } else if (curr !== 'done') {
          nextAnimated.delete(i);
        }
      }
    } else {
      nextAnimated.clear();
    }
    effectiveAnimated = nextAnimated;
    setAnimState({
      scramble: tracker.scramble,
      interactive,
      animatedIndices: nextAnimated,
      prevStatuses: statuses,
    });
  }

  const containerClass =
    variant === 'training'
      ? 'flex flex-wrap justify-center items-center gap-x-2 sm:gap-x-3 gap-y-1.5 sm:gap-y-2 font-mono-tabular text-lg sm:text-xl font-medium leading-[1.35]'
      : 'flex flex-wrap justify-center items-center gap-x-2.5 sm:gap-x-3.5 gap-y-2 sm:gap-y-3 font-mono-tabular font-medium leading-[1.3]';

  const tokenWidthClass =
    variant === 'training'
      ? 'min-w-[2.05ch] sm:min-w-[2.15ch]'
      : 'min-w-[2.15ch] sm:min-w-[2.25ch]';

  return (
    <div
      data-testid={testId}
      style={style}
      className={`${containerClass} transition-opacity duration-200 ${dimmed ? 'opacity-40' : 'opacity-100'}`}
    >
      {tracker.tokens.map((tok, i) => {
        const status = statuses[i] ?? 'pending';
        const isCompleted = status === 'done' || status === 'just-done';
        const stateClass = !interactive
          ? 'scramble-token--static'
          : isCompleted
            ? effectiveAnimated.has(i)
              ? 'scramble-token--completed'
              : 'scramble-token--done-settled'
            : status === 'half'
              ? 'scramble-token--half'
              : status === 'active'
                ? 'scramble-token--active'
                : 'scramble-token--pending';

        return (
          <span
            key={`${tracker.scramble}-${i}`}
            data-scramble-token-index={i}
            data-scramble-token-status={interactive ? status : 'static'}
            className={`scramble-token ${tokenWidthClass} ${stateClass}`}
          >
            {formatMoveDisplay(tok, wcaNotation)}
          </span>
        );
      })}
    </div>
  );
}
