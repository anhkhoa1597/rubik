import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import { MockGanCubeClient } from '../../src/modules/gan-ble';
import { PlaygroundPage } from '../../src/features/playground/PlaygroundPage';
import { useAppStore } from '../../src/stores/useAppStore';

const dbs: TrainerDb[] = [];

function freshDb(name: string): TrainerDb {
  const db = createTrainerDb(`timer-modes-${name}-${Date.now()}-${Math.random()}`);
  dbs.push(db);
  return db;
}

afterEach(async () => {
  cleanup();
  await useAppStore.getState().disconnectSmartCube();
  useAppStore.getState().resetPlaygroundState();
  while (dbs.length > 0) {
    const db = dbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('Playground dual timer start/stop modes (hold -> manual stop vs cube turn -> auto stop)', () => {
  it('hold Spacebar to start keeps timer running even after smart cube is solved, and stops only on Spacebar/tap', async () => {
    const db = freshDb('manual-hold');
    await useAppStore.getState().init(db);
    await useAppStore.getState().saveSettingsPatch({ timerHoldMs: 50 });
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    render(<PlaygroundPage />);

    // Finish a 2-move scramble -> timerPhase becomes 'ready' (manualHoldReady = false)
    useAppStore.getState().setScramble("R U");
    mock.emitAlg("R U", { startTimestampMs: 1000, stepMs: 20 });
    expect(useAppStore.getState().timerPhase).toBe('ready');
    expect(useAppStore.getState().manualHoldReady).toBe(false);

    // Hold Spacebar past timerHoldMs -> release -> starts in 'manual' mode
    fireEvent.keyDown(window, { code: 'Space' });
    expect(useAppStore.getState().timerPhase).toBe('holding');

    await waitFor(() => {
      expect(useAppStore.getState().manualHoldReady).toBe(true);
      expect(useAppStore.getState().timerPhase).toBe('ready');
    });

    fireEvent.keyUp(window, { code: 'Space' });
    expect(useAppStore.getState().timerPhase).toBe('solving');
    expect(useAppStore.getState().activeTimerTrigger).toBe('manual');

    // Hint confirms manual press/tap stop is required
    expect(screen.getByTestId('solving-stop-hint').textContent).toMatch(/để dừng/i);

    // Solve the physical GAN i4 cube completely (U' R' -> solved!)
    mock.emitAlg("U' R'", { startTimestampMs: 2000, stepMs: 40 });

    // Timer MUST STILL BE RUNNING until user explicitly presses Spacebar or taps!
    expect(useAppStore.getState().timerPhase).toBe('solving');
    expect(useAppStore.getState().solves).toHaveLength(0);

    // Now user presses Spacebar to stop -> solve finishes & saves!
    fireEvent.keyDown(window, { code: 'Space' });
    await waitFor(() => {
      expect(useAppStore.getState().timerPhase).toBe('finished');
      expect(useAppStore.getState().solves).toHaveLength(1);
    });
  });

  it('turning smart cube directly (without holding) starts immediately, ignores Spacebar tap, and auto-stops when solved', async () => {
    const db = freshDb('cube-auto');
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    render(<PlaygroundPage />);

    // Complete 2-move scramble -> ready
    useAppStore.getState().setScramble("R U");
    mock.emitAlg("R U", { startTimestampMs: 1000, stepMs: 20 });
    expect(useAppStore.getState().timerPhase).toBe('ready');

    // Do NOT hold Spacebar — just start turning the cube (U')!
    mock.emitQuarterMove('U', -1, 2000);
    expect(useAppStore.getState().timerPhase).toBe('solving');
    expect(useAppStore.getState().activeTimerTrigger).toBe('cube');
    expect(screen.queryByTestId('solving-stop-hint')).toBeNull();

    // Accidental Spacebar tap does NOT stop a cube-started solve
    fireEvent.keyDown(window, { code: 'Space' });
    expect(useAppStore.getState().timerPhase).toBe('solving');

    // Finishing the cube (R' -> solved!) auto-stops immediately and saves!
    mock.emitQuarterMove('R', -1, 2250);
    await waitFor(() => {
      expect(useAppStore.getState().timerPhase).toBe('finished');
      expect(useAppStore.getState().solves).toHaveLength(1);
    });
    expect(useAppStore.getState().solves[0]?.isSmartCube).toBe(true);
  });

  it('releasing Spacebar too early from ready restores ready phase without falsely starting', async () => {
    const db = freshDb('early-release');
    await useAppStore.getState().init(db);
    await useAppStore.getState().saveSettingsPatch({ timerHoldMs: 500 });
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    render(<PlaygroundPage />);

    useAppStore.getState().setScramble("R U");
    mock.emitAlg("R U", { startTimestampMs: 1000, stepMs: 20 });
    expect(useAppStore.getState().timerPhase).toBe('ready');

    // Quick Spacebar press & release (< 500ms) -> stays cleanly in 'ready'
    fireEvent.keyDown(window, { code: 'Space' });
    expect(useAppStore.getState().timerPhase).toBe('holding');
    fireEvent.keyUp(window, { code: 'Space' });
    expect(useAppStore.getState().timerPhase).toBe('ready');
    expect(useAppStore.getState().manualHoldReady).toBe(false);

    // Still able to start by turning cube directly!
    mock.emitQuarterMove('U', -1, 2000);
    expect(useAppStore.getState().timerPhase).toBe('solving');
    expect(useAppStore.getState().activeTimerTrigger).toBe('cube');
  });

  it('touch-holding timer on mobile starts manual mode, stays running after cube solved, and stops on screen tap', async () => {
    const db = freshDb('mobile-touch-hold');
    await useAppStore.getState().init(db);
    await useAppStore.getState().saveSettingsPatch({ timerHoldMs: 50 });
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    render(<PlaygroundPage />);

    useAppStore.getState().setScramble("R U");
    mock.emitAlg("R U", { startTimestampMs: 1000, stepMs: 20 });
    expect(useAppStore.getState().timerPhase).toBe('ready');

    const touchZone = screen.getByTestId('timer-touch-zone');
    fireEvent.pointerDown(touchZone, { button: 0, pointerType: 'touch' });
    expect(useAppStore.getState().timerPhase).toBe('holding');

    await waitFor(() => {
      expect(useAppStore.getState().manualHoldReady).toBe(true);
    });

    fireEvent.pointerUp(window, { pointerType: 'touch' });
    expect(useAppStore.getState().timerPhase).toBe('solving');
    expect(useAppStore.getState().activeTimerTrigger).toBe('manual');

    // Solving GAN i4 does NOT auto-stop a touch-hold solve
    mock.emitAlg("U' R'", { startTimestampMs: 2000, stepMs: 40 });
    expect(useAppStore.getState().timerPhase).toBe('solving');

    // Tapping anywhere on the solving screen stops and saves (and rapid double-tap only saves once!)
    const hintEl = screen.getByTestId('solving-stop-hint');
    fireEvent.pointerDown(hintEl, { button: 0, pointerType: 'touch' });
    fireEvent.pointerDown(hintEl, { button: 0, pointerType: 'touch' });

    await waitFor(() => {
      expect(useAppStore.getState().timerPhase).toBe('finished');
      expect(useAppStore.getState().solves).toHaveLength(1);
    });
  });

  it('requires holding for timerHoldMs and releasing before entering 15s inspection', async () => {
    const db = freshDb('hold-for-inspection');
    await useAppStore.getState().init(db);
    await useAppStore.getState().saveSettingsPatch({
      inspectionEnabled: true,
      timerHoldMs: 60,
    });

    render(<PlaygroundPage />);

    const touchZone = screen.getByTestId('timer-touch-zone');

    // Quick accidental tap (< timerHoldMs) must NOT enter inspection
    fireEvent.pointerDown(touchZone, { button: 0, pointerType: 'touch' });
    expect(useAppStore.getState().timerPhase).toBe('holding');
    fireEvent.pointerUp(window, { pointerType: 'touch' });
    expect(useAppStore.getState().timerPhase).toBe('idle');

    // Holding >= timerHoldMs turns ready without jumping into inspection yet; releasing enters inspection!
    fireEvent.pointerDown(touchZone, { button: 0, pointerType: 'touch' });
    await waitFor(() => {
      expect(useAppStore.getState().manualHoldReady).toBe(true);
    });
    expect(useAppStore.getState().timerPhase).toBe('ready');

    fireEvent.pointerUp(window, { pointerType: 'touch' });
    expect(useAppStore.getState().timerPhase).toBe('inspection');
  });
});
