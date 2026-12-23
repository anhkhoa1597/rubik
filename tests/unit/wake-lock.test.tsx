import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useWakeLock } from '../../src/hooks/useWakeLock';

function WakeLockProbe({ active }: { active: boolean }) {
  const locked = useWakeLock(active);
  return <div data-testid="wake-state">{locked ? 'locked' : 'unlocked'}</div>;
}

const originalWakeLock = Object.getOwnPropertyDescriptor(navigator, 'wakeLock');
const originalVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: state,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  cleanup();
  if (originalWakeLock) {
    Object.defineProperty(navigator, 'wakeLock', originalWakeLock);
  } else {
    delete (navigator as unknown as Record<string, unknown>).wakeLock;
  }
  if (originalVisibility) {
    Object.defineProperty(document, 'visibilityState', originalVisibility);
  }
});

describe('useWakeLock (Mobile Screen Wake Lock)', () => {
  it('acquires wake lock when active, re-acquires after visibility return, and releases when disabled', async () => {
    const releaseListeners: (() => void)[] = [];
    const releaseMock = vi.fn(async () => {
      for (const fn of [...releaseListeners]) fn();
    });
    const requestMock = vi.fn(async () => ({
      released: false,
      release: releaseMock,
      addEventListener: (_type: 'release', fn: () => void) => {
        releaseListeners.push(fn);
      },
      removeEventListener: (_type: 'release', fn: () => void) => {
        const idx = releaseListeners.indexOf(fn);
        if (idx >= 0) releaseListeners.splice(idx, 1);
      },
    }));

    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request: requestMock },
    });

    const { rerender } = render(<WakeLockProbe active={false} />);
    expect(requestMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('wake-state').textContent).toBe('unlocked');

    // Activate -> acquires screen wake lock
    rerender(<WakeLockProbe active={true} />);
    await vi.waitFor(() => {
      expect(screen.getByTestId('wake-state').textContent).toBe('locked');
    });
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith('screen');

    // Simulate OS releasing wake lock when tab goes hidden, then returning to visible
    act(() => {
      for (const fn of [...releaseListeners]) fn();
      setVisibility('hidden');
    });
    expect(screen.getByTestId('wake-state').textContent).toBe('unlocked');

    act(() => {
      setVisibility('visible');
    });
    await vi.waitFor(() => {
      expect(screen.getByTestId('wake-state').textContent).toBe('locked');
    });
    expect(requestMock).toHaveBeenCalledTimes(2);

    // Disable -> releases cleanly
    rerender(<WakeLockProbe active={false} />);
    expect(releaseMock).toHaveBeenCalled();
    expect(screen.getByTestId('wake-state').textContent).toBe('unlocked');
  });

  it('safely no-ops when navigator.wakeLock is unavailable', () => {
    delete (navigator as unknown as Record<string, unknown>).wakeLock;
    render(<WakeLockProbe active={true} />);
    expect(screen.getByTestId('wake-state').textContent).toBe('unlocked');
  });
});
