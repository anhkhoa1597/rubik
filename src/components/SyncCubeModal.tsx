import { X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { Cube3D } from '../modules/cube-engine';
import { useAppStore } from '../stores/useAppStore';

export function SyncCubeModal() {
  const {
    route,
    connectionStatus,
    syncModalOpen,
    facelets,
    lastCubeMove,
    gyroStraightFront,
    settings,
    setSyncModalOpen,
    confirmSyncCorrect,
    markCubeSolvedAndCloseSync,
  } = useAppStore(
    useShallow((s) => ({
      route: s.route,
      connectionStatus: s.connectionStatus,
      syncModalOpen: s.syncModalOpen,
      facelets: s.facelets,
      lastCubeMove: s.lastCubeMove,
      gyroStraightFront: s.gyroStraightFront,
      settings: s.settings,
      setSyncModalOpen: s.setSyncModalOpen,
      confirmSyncCorrect: s.confirmSyncCorrect,
      markCubeSolvedAndCloseSync: s.markCubeSolvedAndCloseSync,
    })),
  );

  if (!syncModalOpen) return null;

  const isTraining = route === 'training';
  const followLiveGyro =
    connectionStatus === 'connected' &&
    settings.gyroEnabled &&
    (isTraining ? settings.showGyroInTraining : settings.showGyroInPlayground);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-cube-title"
    >
      <div className="relative w-full max-w-sm rounded-3xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-6 flex flex-col items-center text-center shadow-2xl">
        <button
          type="button"
          onClick={() => setSyncModalOpen(false)}
          aria-label="Đóng hộp thoại đồng bộ cube"
          className="absolute top-4 right-4 min-h-11 min-w-11 inline-flex items-center justify-center rounded-full bg-[var(--color-surface-elevated)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="my-2">
          <Cube3D
            facelets={facelets}
            lastMove={lastCubeMove}
            size={205}
            topFace={isTraining ? (followLiveGyro ? 'U' : 'D') : settings.topFace}
            straightFront={gyroStraightFront}
            followLiveGyro={followLiveGyro}
          />
        </div>

        <h2 id="sync-cube-title" className="text-xl font-semibold tracking-tight">
          Đồng bộ khối Rubik
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-[var(--color-muted-foreground)] max-w-xs">
          Đây là trạng thái hệ thống đang ghi nhận. Kiểm tra xem có khớp với GAN i4 trên tay bạn không.
        </p>

        <button
          type="button"
          onClick={confirmSyncCorrect}
          className="mt-5 w-full min-h-12 rounded-full border border-[var(--color-accent-edge)] bg-[var(--color-accent-soft)] hover:bg-[var(--color-accent-soft-hover)] text-sm font-medium text-[var(--color-accent)] transition-colors cursor-pointer"
        >
          Khớp rồi [R4]
        </button>

        <div className="my-5 w-full border-t border-[var(--color-border)]" />

        <p className="text-xs leading-relaxed text-[var(--color-muted-foreground)] max-w-xs">
          <strong className="text-[var(--color-foreground)]">Không khớp?</strong> Giải hoàn chỉnh
          GAN i4 rồi đánh dấu đã giải.
        </p>

        <button
          type="button"
          onClick={() => void markCubeSolvedAndCloseSync()}
          className="mt-3.5 w-full min-h-12 rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] hover:bg-[var(--color-muted)] text-sm font-medium text-[var(--color-foreground)] transition-colors cursor-pointer"
        >
          Đánh dấu đã giải [D8]
        </button>
      </div>
    </div>
  );
}
