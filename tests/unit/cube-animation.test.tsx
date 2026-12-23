import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  Cube3D,
  SOLVED_FACELETS,
  applyAlg,
  applyMove,
  findLiveMovePath,
  getLayerTurnSpec,
  getLiveGyro,
  inferSingleMove,
  recordLiveMove,
  subscribeLiveGyro,
} from '../../src/modules/cube-engine';
import { MockGanCubeClient } from '../../src/modules/gan-ble';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';

const testDbs: TrainerDb[] = [];

function freshDb(label: string): TrainerDb {
  const db = createTrainerDb(`cube-anim-${label}-${Date.now()}-${Math.random()}`);
  testDbs.push(db);
  return db;
}

afterEach(async () => {
  cleanup();
  await useAppStore.getState().disconnectSmartCube();
  while (testDbs.length > 0) {
    const db = testDbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('cubeAnimation: 3D layer turn specs & single-move inference', () => {
  it('computes exact CSS 3D axis, inverse start angle, and cubie predicates for outer, wide, and slice moves', () => {
    const r = getLayerTurnSpec('R')!;
    expect(r.axis).toBe('X');
    expect(r.fromDeg).toBe(-90);
    expect(r.match(1, 0, 0)).toBe(true);
    expect(r.match(0, 0, 0)).toBe(false);

    const uPrime = getLayerTurnSpec("U'")!;
    expect(uPrime.axis).toBe('Y');
    expect(uPrime.fromDeg).toBe(-90);
    expect(uPrime.match(0, -1, 0)).toBe(true);
    expect(uPrime.match(0, 1, 0)).toBe(false);

    const f2 = getLayerTurnSpec('F2')!;
    expect(f2.axis).toBe('Z');
    expect(f2.fromDeg).toBe(-180);
    expect(f2.durationMs).toBeGreaterThan(r.durationMs);
    expect(f2.match(0, 0, 1)).toBe(true);

    const wideR = getLayerTurnSpec('r')!;
    expect(wideR.axis).toBe('X');
    expect(wideR.match(1, 0, 0)).toBe(true);
    expect(wideR.match(0, 0, 0)).toBe(true);
    expect(wideR.match(-1, 0, 0)).toBe(false);

    const sliceM = getLayerTurnSpec('M')!;
    expect(sliceM.axis).toBe('X');
    expect(sliceM.fromDeg).toBe(90);
    expect(sliceM.match(0, -1, 1)).toBe(true);
    expect(sliceM.match(1, 0, 0)).toBe(false);
  });

  it('infers exact single-move transitions and ignores multi-move jumps', () => {
    const afterR = applyMove(SOLVED_FACELETS, 'R');
    expect(inferSingleMove(SOLVED_FACELETS, afterR)).toBe('R');

    const afterUPrime = applyMove(afterR, "U'");
    expect(inferSingleMove(afterR, afterUPrime)).toBe("U'");

    const afterWideR = applyMove(SOLVED_FACELETS, 'r');
    expect(inferSingleMove(SOLVED_FACELETS, afterWideR)).toBe('r');

    const multi = applyAlg(SOLVED_FACELETS, "R U R' F'");
    expect(inferSingleMove(SOLVED_FACELETS, multi)).toBeNull();
    expect(inferSingleMove(SOLVED_FACELETS, SOLVED_FACELETS)).toBeNull();
  });
});

describe('Cube3D: 26-cubie layer rotation animation & straight Front-Green / Up-White gyro reset', () => {
  it('mounts turning layer pivot on single-move transition and clears cleanly after animationEnd', () => {
    const { container, rerender } = render(
      <Cube3D facelets={SOLVED_FACELETS} size={200} topFace="U" straightFront />,
    );

    // 54 stickers across 26 cubies
    expect(container.querySelectorAll('[data-sticker-index]')).toHaveLength(54);
    expect(screen.queryByTestId('cube-turning-pivot')).toBeNull();

    // Straight-front 0° orientation on High-DPI Canvas Cube3D
    const root = screen.getByTestId('cube-3d');
    expect(root.getAttribute('data-straight-front')).toBe('true');
    expect(root.getAttribute('data-top-face')).toBe('U');
    expect(root.querySelector('canvas')).not.toBeNull();

    // Apply R turn -> pivot mounts immediately with 9 turning cubies & -90deg start
    const afterR = applyMove(SOLVED_FACELETS, 'R');
    rerender(<Cube3D facelets={afterR} size={200} topFace="U" straightFront />);

    const pivot = screen.getByTestId('cube-turning-pivot');
    expect(root.getAttribute('data-turning-move')).toBe('R');
    expect(pivot.style.getPropertyValue('--turn-deg')).toBe('-90deg');
    expect(pivot.children).toHaveLength(9);

    // Finish CSS animation -> pivot unmounts back to stationary 26 cubies
    fireEvent.animationEnd(pivot);
    expect(screen.queryByTestId('cube-turning-pivot')).toBeNull();
    expect(container.querySelectorAll('[data-sticker-index]')).toHaveLength(54);

    // Subsequent paused turn AFTER animationEnd MUST still animate (monotonic turnId, never collides at id=1!)
    const afterRU = applyMove(afterR, 'U');
    rerender(<Cube3D facelets={afterRU} lastMove="U" size={200} topFace="U" straightFront />);
    const pivot2 = screen.getByTestId('cube-turning-pivot');
    expect(root.getAttribute('data-turning-move')).toBe('U');
    fireEvent.animationEnd(pivot2);
    expect(screen.queryByTestId('cube-turning-pivot')).toBeNull();

    // Multi-move React batch (2 BLE moves arriving before 1 React commit) recovers full live move path!
    const afterRURp = applyMove(afterRU, "R'");
    const afterRURpUp = applyMove(afterRURp, "U'");
    recordLiveMove(afterRU, "R'", afterRURp);
    recordLiveMove(afterRURp, "U'", afterRURpUp);
    expect(findLiveMovePath(afterRU, afterRURpUp)?.map((m) => m.move)).toEqual(["R'", "U'"]);

    rerender(<Cube3D facelets={afterRURpUp} lastMove="U'" size={200} topFace="U" straightFront />);
    expect(screen.getByTestId('cube-turning-pivot')).toBeTruthy();
    expect(root.getAttribute('data-turning-move')).toBe("U'");
  });

  it('resetGyro sets topFace to U (Up White / Front Green), quaternion to identity, and gyroStraightFront to true', async () => {
    const db = freshDb('reset-gyro');
    await useAppStore.getState().init(db);
    await useAppStore.getState().saveSettingsPatch({ topFace: 'D' });
    await useAppStore.getState().connectSmartCube(true);

    useAppStore.getState().resetGyro();

    const state = useAppStore.getState();
    expect(state.gyroStraightFront).toBe(true);
    expect(state.quaternion).toEqual([0, 0, 0, 1]);
    expect(state.settings.topFace).toBe('U');
    expect(getLiveGyro()).toEqual([0, 0, 0, 1]);
  });

  it('streams high-frequency live gyro packets via liveGyroBus with zero Zustand store re-renders', async () => {
    const db = freshDb('live-gyro-bus');
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);

    let storeNotifications = 0;
    const unsubStore = useAppStore.subscribe(() => {
      storeNotifications += 1;
    });
    const receivedLive: (readonly [number, number, number, number] | null)[] = [];
    const unsubLive = subscribeLiveGyro((q) => receivedLive.push(q));

    const mock = useAppStore.getState().client as MockGanCubeClient;
    mock.emitRawGyro([0.1, 0.2, 0.3, 0.92]);
    mock.emitRawGyro([0.2, 0.3, 0.4, 0.84]);
    mock.emitRawGyro([0.3, 0.4, 0.5, 0.7]);

    unsubStore();
    unsubLive();

    expect(receivedLive).toHaveLength(3);
    expect(storeNotifications).toBe(0);
    expect(getLiveGyro()).not.toBeNull();
  });
});
