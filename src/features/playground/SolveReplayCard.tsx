import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import {
  Cube3D,
  SOLVED_FACELETS,
  type Quaternion,
} from '../../modules/cube-engine';
import type {
  PhaseBreakdownRecord,
  TimedMove,
} from '../../modules/storage-backup';
import {
  getPhaseColor,
  getPhasePausedColor,
} from './solveAnalysisUtils';

export interface SolveReplayCardProps {
  solveTimeMs: number;
  moves: readonly TimedMove[];
  phases: readonly PhaseBreakdownRecord[];
  totalPhaseMs: number;
  replayStates: readonly string[];
  playIdx: number;
  playing: boolean;
  speed: number;
  replayGyro: boolean;
  hasRecordedGyro: boolean;
  activeReplayQuat: Quaternion | null;
  currentReplayMs: number;
  thumbPct: number;
  onCycleSpeed: () => void;
  onToggleGyro: () => void;
  onSeek: (idx: number) => void;
  onTogglePlay: () => void;
}

export function SolveReplayCard({
  solveTimeMs,
  moves,
  phases,
  totalPhaseMs,
  replayStates,
  playIdx,
  playing,
  speed,
  replayGyro,
  hasRecordedGyro,
  activeReplayQuat,
  currentReplayMs,
  thumbPct,
  onCycleSpeed,
  onToggleGyro,
  onSeek,
  onTogglePlay,
}: SolveReplayCardProps) {
  return (
    <div
      data-testid="solve-replay-card"
      className="p-4 md:p-5 flex flex-col justify-between gap-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="font-mono-tabular text-sm text-[var(--color-muted-foreground)]">
            replay
          </span>
          <span
            data-testid="replay-gyro-mode-label"
            className="text-[11px] text-[var(--color-muted-foreground)]/80"
          >
            {replayGyro
              ? hasRecordedGyro
                ? 'Gyro · GAN i4 IMU'
                : 'Gyro · Góc cầm CFOP'
              : 'Góc nhìn cố định'}
          </span>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--color-muted-foreground)]">Speed</span>
            <button
              type="button"
              onClick={onCycleSpeed}
              className="min-h-8 min-w-11 px-3 rounded-full bg-[var(--color-surface-elevated)] font-mono-tabular text-xs font-medium text-[var(--color-foreground)] cursor-pointer"
            >
              x{speed}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--color-muted-foreground)]">Gyro</span>
            <button
              type="button"
              role="switch"
              data-testid="replay-gyro-switch"
              aria-label="Bật tắt hướng góc nhìn 3D khi phát lại"
              aria-checked={replayGyro}
              onClick={onToggleGyro}
              className="min-h-10 min-w-11 inline-flex items-center justify-center cursor-pointer rounded-lg"
            >
              <span
                className={`relative h-6 w-11 rounded-full transition-colors flex items-center ${
                  replayGyro ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-muted)]'
                }`}
              >
                <span
                  className={`block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                    replayGyro ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Live Replay 3D Cube */}
      <div className="flex justify-center py-2 md:py-4">
        <Cube3D
          facelets={replayStates[playIdx] ?? SOLVED_FACELETS}
          lastMove={playIdx > 0 ? (moves[playIdx - 1]?.move ?? null) : null}
          size={200}
          topFace="U"
          quaternion={activeReplayQuat}
        />
      </div>

      <div className="space-y-2.5">
        <p className="text-center font-mono-tabular text-xs text-[var(--color-muted-foreground)]">
          {(currentReplayMs / 1000).toFixed(2)} / {(solveTimeMs / 1000).toFixed(2)}
          {' · '}
          {playIdx}/{moves.length} moves
        </p>

        {/* Dual-Tone Color-Coded Scrubber (dimmed Recognition pause + vibrant Execution) */}
        <div className="relative py-2">
          <div className="h-2 w-full rounded-full overflow-hidden flex bg-[var(--color-surface-elevated)]">
            {phases.length > 0 && totalPhaseMs > 0 ? (
              phases.map((p, idx) => {
                const segDur = Math.max(50, p.durationMs);
                const totalPct = (segDur / totalPhaseMs) * 100;
                const pauseMs = p.phase === 'Cross' ? 0 : p.recognitionMs;
                const pauseShare = Math.min(0.92, Math.max(0, pauseMs / segDur));
                const execShare = 1 - pauseShare;
                return (
                  <div
                    key={`${p.phase}-${idx}`}
                    style={{ width: `${totalPct}%` }}
                    className="h-full flex"
                  >
                    {pauseShare > 0.02 && (
                      <div
                        style={{
                          width: `${pauseShare * 100}%`,
                          backgroundColor: getPhasePausedColor(p.phase),
                        }}
                        className="h-full"
                      />
                    )}
                    <div
                      style={{
                        width: `${execShare * 100}%`,
                        backgroundColor: getPhaseColor(p.phase, idx),
                      }}
                      className="h-full"
                    />
                  </div>
                );
              })
            ) : (
              <div className="h-full w-full bg-[var(--color-accent)]/60" />
            )}
          </div>
          <input
            type="range"
            min={0}
            max={moves.length}
            value={playIdx}
            aria-label="Thanh tua phát lại 3D"
            onChange={(e) => onSeek(Number(e.target.value))}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
          {/* Visible White Scrubber Thumb */}
          <div
            style={{
              left: `calc(${thumbPct}% - 4px)`,
            }}
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-5 w-2 rounded-full bg-white shadow-md transition-[left] duration-75"
          />
        </div>

        {/* Transport Controls: |<  <  [Play/Pause]  >  >| */}
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onSeek(0)}
            aria-label="Về đầu lượt giải"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer"
          >
            <SkipBack className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => onSeek(Math.max(0, playIdx - 1))}
            aria-label="Lùi 1 bước"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={playing ? 'Tạm dừng phát lại' : 'Phát lại lượt giải'}
            className="h-12 w-12 rounded-full bg-[var(--color-surface-elevated)] hover:bg-[var(--color-muted)] text-[var(--color-foreground)] inline-flex items-center justify-center cursor-pointer"
          >
            {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={() => onSeek(Math.min(moves.length, playIdx + 1))}
            aria-label="Tiến 1 bước"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => onSeek(moves.length)}
            aria-label="Tới cuối lượt giải"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer"
          >
            <SkipForward className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
