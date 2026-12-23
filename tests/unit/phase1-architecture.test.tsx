import 'fake-indexeddb/auto';
import { Profiler } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CubeConnectionPill } from '../../src/components/CubeConnectionPill';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';
import { applyMove, SOLVED_FACELETS } from '../../src/modules/cube-engine';
import { useAppStore } from '../../src/stores/useAppStore';

afterEach(() => {
  cleanup();
  useAppStore.setState({
    connectionStatus: 'disconnected',
    deviceName: null,
    batteryLevel: null,
    facelets: SOLVED_FACELETS,
    lastCubeMove: null,
    activeSolveMoves: [],
  });
});

describe('Phase 1 Architecture: Clean Header, Selector Render Isolation & ErrorBoundary', () => {
  it('removes temporary JSON export button from CubeConnectionPill and skips re-renders on high-frequency facelets/move updates', () => {
    useAppStore.setState({
      connectionStatus: 'connected',
      deviceName: 'GANi4_TEST',
      batteryLevel: 85,
    });

    let renderCount = 0;
    render(
      <Profiler
        id="connection-pill"
        onRender={() => {
          renderCount += 1;
        }}
      >
        <CubeConnectionPill />
      </Profiler>,
    );

    // 1. No temporary JSON button in header or dropdown
    expect(screen.queryByTestId('export-cube-json-btn')).toBeNull();
    expect(screen.queryByText(/^JSON$/i)).toBeNull();

    const baselineRenders = renderCount;

    // 2. Simulate rapid GAN i4 moves mutating facelets, lastCubeMove, and activeSolveMoves
    act(() => {
      const moved = applyMove(SOLVED_FACELETS, 'R');
      useAppStore.setState({
        facelets: moved,
        lastCubeMove: 'R',
        activeSolveMoves: [{ move: 'R', timestampMs: 1000 }],
      });
      useAppStore.setState({
        facelets: applyMove(moved, 'U'),
        lastCubeMove: 'U',
        activeSolveMoves: [
          { move: 'R', timestampMs: 1000 },
          { move: 'U', timestampMs: 1120 },
        ],
      });
    });

    // CubeConnectionPill uses targeted useShallow selector so it must NOT re-render on moves!
    expect(renderCount).toBe(baselineRenders);

    // 3. Updating batteryLevel DOES trigger a clean update
    act(() => {
      useAppStore.setState({ batteryLevel: 84 });
    });
    expect(renderCount).toBeGreaterThan(baselineRenders);
    expect(screen.getByText('84%')).toBeTruthy();
  });

  it('isolates crashing child components inside ErrorBoundary without tearing down sibling UI and recovers on retry', () => {
    const spyError = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldCrash = true;

    function FlakyView() {
      if (shouldCrash) {
        throw new Error('Simulated render crash');
      }
      return <div data-testid="recovered-view">Đã khôi phục thành công</div>;
    }

    const onReset = vi.fn();
    render(
      <div>
        <div data-testid="ble-shell-alive">GAN i4 Connected</div>
        <ErrorBoundary title="Màn hình bị lỗi" onReset={onReset}>
          <FlakyView />
        </ErrorBoundary>
      </div>,
    );

    // Sibling shell remains untouched while fallback catches the error
    expect(screen.getByTestId('ble-shell-alive')).toBeTruthy();
    expect(screen.getByTestId('error-boundary-fallback')).toBeTruthy();
    expect(screen.getByText(/Simulated render crash/)).toBeTruthy();

    // Retry recovers cleanly
    shouldCrash = false;
    fireEvent.click(screen.getByRole('button', { name: /Tải lại màn hình/i }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('recovered-view')).toBeTruthy();

    spyError.mockRestore();
  });
});
