import { useEffect, useState } from 'react';

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
  removeEventListener?: (type: 'release', listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

/**
 * Automatically acquires a Screen Wake Lock while `active` is true (e.g., when GAN i4
 * is connected or while solving/training hands-free on mobile), re-acquires when the
 * browser tab becomes visible again, and cleanly releases when idle or unmounted.
 * Safely no-ops on browsers/environments without `navigator.wakeLock`.
 */
export function useWakeLock(active: boolean): boolean {
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    if (!active || typeof navigator === 'undefined') {
      setLocked(false);
      return;
    }

    const nav = navigator as unknown as NavigatorWithWakeLock;
    if (!nav.wakeLock || typeof nav.wakeLock.request !== 'function') {
      setLocked(false);
      return;
    }

    let cancelled = false;
    let sentinel: WakeLockSentinelLike | null = null;

    const handleRelease = () => {
      if (!cancelled) {
        setLocked(false);
      }
      sentinel = null;
    };

    const requestLock = async () => {
      if (cancelled || sentinel) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const next = await nav.wakeLock!.request('screen');
        if (cancelled) {
          await next.release().catch(() => {});
          return;
        }
        sentinel = next;
        sentinel.addEventListener?.('release', handleRelease);
        setLocked(true);
      } catch {
        // Ignore NotAllowedError (battery saver / background tab / unsupported policy)
        if (!cancelled) {
          setLocked(false);
        }
      }
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void requestLock();
      }
    };

    void requestLock();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      cancelled = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      const activeSentinel = sentinel;
      sentinel = null;
      if (activeSentinel) {
        activeSentinel.removeEventListener?.('release', handleRelease);
        void activeSentinel.release().catch(() => {});
      }
      setLocked(false);
    };
  }, [active]);

  return locked;
}
