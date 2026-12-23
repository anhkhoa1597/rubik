import { memo, useEffect, useRef } from 'react';
import { GestureHud } from '../../components/GestureHud';
import { Cube3D, type FaceChar } from '../../modules/cube-engine';
import { formatTimeMs } from './stats';

/**
 * Zero-re-render 120fps/240fps live solving timer.
 * Updates its own DOM node directly inside requestAnimationFrame so neither
 * PlaygroundPage nor Cube3D re-renders on timer ticks, and facelet moves never
 * reset the displayed time.
 */
const LiveSolveTimer = memo(function LiveSolveTimer({
  timerStartHostMs,
  initialMs,
}: {
  timerStartHostMs: number | null;
  initialMs: number;
}) {
  const elRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (timerStartHostMs === null) {
      if (elRef.current) {
        elRef.current.textContent = formatTimeMs(initialMs);
      }
      return;
    }
    let rafId = 0;
    const tick = () => {
      const ms = Math.max(0, performance.now() - timerStartHostMs);
      if (elRef.current) {
        elRef.current.textContent = formatTimeMs(ms);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    tick();
    return () => window.cancelAnimationFrame(rafId);
  }, [timerStartHostMs, initialMs]);

  const fallbackMs =
    timerStartHostMs !== null ? Math.max(0, performance.now() - timerStartHostMs) : initialMs;

  return (
    <div
      ref={elRef}
      data-testid="timer-display"
      className="font-mono-tabular text-6xl sm:text-7xl font-medium tracking-tight text-[var(--color-foreground)]"
    >
      {formatTimeMs(fallbackMs)}
    </div>
  );
});

export interface SolvingOverlayProps {
  isRegularMode: boolean;
  displayFacelets: string;
  lastCubeMove: string | null;
  topFace: FaceChar;
  gyroStraightFront: boolean;
  followLiveGyro: boolean;
  hideTimerWhileSolving: boolean;
  timerStartHostMs: number | null;
  elapsedMs: number;
  canManuallyStopSolving: boolean;
  onManualStop: () => void;
  onAbort: () => void;
}

export function SolvingOverlay({
  isRegularMode,
  displayFacelets,
  lastCubeMove,
  topFace,
  gyroStraightFront,
  followLiveGyro,
  hideTimerWhileSolving,
  timerStartHostMs,
  elapsedMs,
  canManuallyStopSolving,
  onManualStop,
  onAbort,
}: SolvingOverlayProps) {
  return (
    <div
      className="flex-1 flex flex-col items-center justify-center gap-6 px-6 py-8 select-none touch-none"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        if (canManuallyStopSolving) {
          onManualStop();
        }
      }}
    >
      {!isRegularMode && (
        <Cube3D
          facelets={displayFacelets}
          lastMove={lastCubeMove}
          size={235}
          topFace={topFace}
          straightFront={gyroStraightFront}
          followLiveGyro={followLiveGyro}
        />
      )}

      {hideTimerWhileSolving ? (
        <div
          data-testid="timer-hidden-indicator"
          className="flex flex-col items-center gap-2 py-4"
        >
          <span className="h-3.5 w-3.5 rounded-full bg-[var(--color-accent)] animate-pulse" />
          <p className="font-mono-tabular text-2xl sm:text-3xl font-medium text-[var(--color-muted-foreground)] tracking-wide">
            Đang giải...
          </p>
        </div>
      ) : (
        <LiveSolveTimer timerStartHostMs={timerStartHostMs} initialMs={elapsedMs} />
      )}

      <p
        data-testid="solving-stop-hint"
        className="font-mono-tabular text-xs text-center text-[var(--color-muted-foreground)]"
      >
        {canManuallyStopSolving ? (
          <>
            <span className="hidden sm:inline">
              Nhấn <span className="text-[var(--color-accent)] font-semibold">[SPACE]</span> hoặc chạm màn hình để dừng
            </span>
            <span className="sm:hidden">Chạm màn hình để dừng đồng hồ</span>
          </>
        ) : (
          <span>Tự động dừng khi giải xong khối GAN i4</span>
        )}
      </p>

      <button
        type="button"
        onClick={onAbort}
        className="min-h-12 px-8 rounded-full border border-[var(--color-destructive)]/25 bg-[#2B1B1D] hover:bg-[#382124] text-base font-medium text-[var(--color-destructive-text)] cursor-pointer transition-colors"
      >
        Abort
      </button>

      {!isRegularMode && <GestureHud context="playground-idle" isSolving />}
    </div>
  );
}
