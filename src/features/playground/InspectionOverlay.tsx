import { Cube3D, type FaceChar } from '../../modules/cube-engine';
import type { SolvePenalty } from '../../modules/storage-backup';
import type { TimerPhase } from '../../stores/useAppStore';

export interface InspectionOverlayProps {
  timerPhase: TimerPhase;
  manualHoldReady: boolean;
  isRegularMode: boolean;
  displayFacelets: string;
  lastCubeMove: string | null;
  isDesktop: boolean;
  topFace: FaceChar;
  gyroStraightFront: boolean;
  followLiveGyro: boolean;
  inspectionElapsedSec: number;
  inspectionPenalty: SolvePenalty;
  onBeginHold: () => void;
  onReleaseHold: () => void;
  onAbort: () => void;
}

export function InspectionOverlay({
  timerPhase,
  manualHoldReady,
  isRegularMode,
  displayFacelets,
  lastCubeMove,
  isDesktop,
  topFace,
  gyroStraightFront,
  followLiveGyro,
  inspectionElapsedSec,
  inspectionPenalty,
  onBeginHold,
  onReleaseHold,
  onAbort,
}: InspectionOverlayProps) {
  return (
    <div
      data-testid="inspection-view"
      className="flex-1 flex flex-col items-center justify-center gap-6 sm:gap-7 px-6 py-8 select-none touch-none"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        onBeginHold();
      }}
      onPointerUp={onReleaseHold}
    >
      <p className="font-mono-tabular text-lg sm:text-[23px] text-center text-[var(--color-muted-foreground)] tracking-tight leading-relaxed">
        {timerPhase === 'ready' && manualHoldReady
          ? 'Thả tay để bắt đầu (nhấn để dừng)'
          : timerPhase === 'holding'
            ? 'Giữ yên cho đến khi chuyển xanh...'
            : 'Quan sát ngay — bắt đầu khi bạn sẵn sàng'}
      </p>

      {!isRegularMode && (
        <div className="flex flex-col items-center">
          <Cube3D
            facelets={displayFacelets}
            lastMove={lastCubeMove}
            size={isDesktop ? 245 : 220}
            topFace={topFace}
            straightFront={gyroStraightFront}
            followLiveGyro={followLiveGyro}
          />
          <div
            aria-hidden="true"
            className="w-32 h-4 rounded-full bg-black/55 blur-md -mt-2 pointer-events-none"
          />
        </div>
      )}

      <div className="flex items-center justify-center gap-3">
        <span
          data-testid="timer-display"
          className={`font-mono-tabular text-6xl sm:text-7xl font-medium tracking-tight transition-colors ${
            timerPhase === 'ready' && manualHoldReady
              ? 'text-[var(--color-optimal)]'
              : timerPhase === 'holding'
                ? 'text-[var(--color-accent)]'
                : inspectionPenalty === 'dnf'
                  ? 'text-[var(--color-destructive)]'
                  : inspectionPenalty === '+2'
                    ? 'text-[var(--color-warning)]'
                    : 'text-[var(--color-foreground)]'
          }`}
        >
          {inspectionElapsedSec}
        </span>
        {inspectionPenalty === '+2' && (
          <span className="rounded-lg bg-[var(--color-warning)] px-3 py-1 font-mono-tabular text-lg font-bold text-[#131619]">
            +2
          </span>
        )}
        {inspectionPenalty === 'dnf' && (
          <span className="rounded-lg bg-[var(--color-destructive)] px-3 py-1 font-mono-tabular text-lg font-bold text-white">
            DNF
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={onAbort}
        className="mt-2 min-h-11 px-5 rounded-full text-xs font-medium text-[var(--color-disabled)] hover:text-[var(--color-destructive-text)] hover:bg-[#2B1B1D]/60 cursor-pointer transition-colors"
      >
        Hủy quan sát [Esc]
      </button>
    </div>
  );
}
