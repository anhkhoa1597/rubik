import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  detectGyroAxisRotation,
  detectWideMoveWithGyro,
  detectWideOrSlicePair,
  quaternionToEulerDeg,
} from '../../src/modules/cube-engine';
import { ganToScreenQuaternion } from '../../src/modules/gan-ble';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';

const testDbs: TrainerDb[] = [];

function freshDb(label: string): TrainerDb {
  const db = createTrainerDb(`diag-${label}-${Date.now()}-${Math.random()}`);
  testDbs.push(db);
  return db;
}

afterEach(async () => {
  await useAppStore.getState().disconnectSmartCube();
  while (testDbs.length > 0) {
    const db = testDbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('sensorDiagnostics: GAN i4 IMU mapping, Gyro Euler XYZ, wide (r/u/l) & slice (M/E/S)', () => {
  it('maps GAN i4 hardware IMU axes (+X Red, +Y Blue, +Z White) into exact WCA x/y/z rotations', () => {
    const s = Math.SQRT1_2;
    expect(quaternionToEulerDeg([0, 0, 0, 1])).toEqual({ x: 0, y: 0, z: 0 });

    // Physical WCA `x` (Front Green -> Up White) produces negative X rotation on GAN hardware
    const screenX = ganToScreenQuaternion([-s, 0, 0, s]);
    const eX = quaternionToEulerDeg(screenX);
    expect(eX.x).toBeGreaterThan(80);
    expect(detectGyroAxisRotation(eX, { x: 0, y: 0, z: 0 })).toBe('x');

    // Physical WCA `y` (Front Green -> Left Orange) produces negative Z rotation on GAN hardware (+Z is Up White!)
    const screenY = ganToScreenQuaternion([0, 0, -s, s]);
    const eY = quaternionToEulerDeg(screenY);
    expect(eY.y).toBeGreaterThan(80);
    expect(detectGyroAxisRotation(eY, { x: 0, y: 0, z: 0 })).toBe('y');

    // Physical WCA `z` (Up White -> Right Red) produces positive Y rotation on GAN hardware (+Y is Back Blue!)
    const screenZ = ganToScreenQuaternion([0, s, 0, s]);
    const eZ = quaternionToEulerDeg(screenZ);
    expect(eZ.z).toBeGreaterThan(80);
    expect(detectGyroAxisRotation(eZ, { x: 0, y: 0, z: 0 })).toBe('z');

    // Opposite directions: x', y', z'
    expect(detectGyroAxisRotation(quaternionToEulerDeg(ganToScreenQuaternion([s, 0, 0, s])), { x: 0, y: 0, z: 0 })).toBe("x'");
    expect(detectGyroAxisRotation(quaternionToEulerDeg(ganToScreenQuaternion([0, 0, s, s])), { x: 0, y: 0, z: 0 })).toBe("y'");
    expect(detectGyroAxisRotation(quaternionToEulerDeg(ganToScreenQuaternion([0, -s, 0, s])), { x: 0, y: 0, z: 0 })).toBe("z'");

    // Real captured GAN i4 telemetry sample for pure WCA `y` (~90°): must NOT hit gimbal lock!
    const realGanY = ganToScreenQuaternion([-0.0699, -0.0625, -0.7095, 0.6985]);
    const realEulerY = quaternionToEulerDeg(realGanY);
    expect(realEulerY.y).toBeGreaterThan(85);
    expect(Math.abs(realEulerY.x)).toBeLessThan(15);
    expect(Math.abs(realEulerY.z)).toBeLessThan(15);
    expect(detectGyroAxisRotation(realEulerY, { x: 0, y: 0, z: 0 })).toBe('y');
  });

  it('detects physical GAN i4 wide moves via single-face + core gyro (r = L + x, u = D + y, f = B + z)', () => {
    const id: [number, number, number, number] = [0, 0, 0, 1];
    const s = Math.SQRT1_2;

    // Physical `r` = GAN emits L + core rotates +x
    expect(detectWideMoveWithGyro('L', id, ganToScreenQuaternion([-s, 0, 0, s]))).toBe('r');
    expect(detectWideMoveWithGyro("L'", id, ganToScreenQuaternion([s, 0, 0, s]))).toBe("r'");

    // Physical `l` = GAN emits R + core rotates -x
    expect(detectWideMoveWithGyro('R', id, ganToScreenQuaternion([s, 0, 0, s]))).toBe('l');

    // Physical `u` = GAN emits D + core rotates +y
    expect(detectWideMoveWithGyro('D', id, ganToScreenQuaternion([0, 0, -s, s]))).toBe('u');
    expect(detectWideMoveWithGyro("D'", id, ganToScreenQuaternion([0, 0, s, s]))).toBe("u'");

    // Physical `f` = GAN emits B + core rotates +z
    expect(detectWideMoveWithGyro('B', id, ganToScreenQuaternion([0, s, 0, s]))).toBe('f');

    // Plain L turn with NO core rotation -> NOT a wide move!
    expect(detectWideMoveWithGyro('L', id, id)).toBeNull();
  });

  it('detects rapid opposite-face pairs as exact WCA slice (M/E/S) moves within 340ms', () => {
    const pairM = detectWideOrSlicePair('R', "L'", 65);
    expect(pairM).not.toBeNull();
    expect(pairM!.slice).toBe('M');

    const pairMPrime = detectWideOrSlicePair("R'", 'L', 180);
    expect(pairMPrime).not.toBeNull();
    expect(pairMPrime!.slice).toBe("M'");

    const pairE = detectWideOrSlicePair('U', "D'", 90);
    expect(pairE).not.toBeNull();
    expect(pairE!.slice).toBe('E');

    const pairS = detectWideOrSlicePair("F'", 'B', 140);
    expect(pairS).not.toBeNull();
    expect(pairS!.slice).toBe('S');

    const pairSPrime = detectWideOrSlicePair('F', "B'", 40);
    expect(pairSPrime).not.toBeNull();
    expect(pairSPrime!.slice).toBe("S'");

    // Too slow (> 340ms) -> independent turns, not a compound move
    expect(detectWideOrSlicePair('R', "L'", 450)).toBeNull();
    // Non-opposite faces -> null
    expect(detectWideOrSlicePair('R', 'U', 50)).toBeNull();
  });

  it('persists gyroEnabled, hideTimerWhileSolving, and regular cubeMode cleanly in AppStore', async () => {
    const db = freshDb('store-settings');
    await useAppStore.getState().init(db);

    expect(useAppStore.getState().settings.gyroEnabled).toBe(true);
    expect(useAppStore.getState().settings.cubeMode).toBe('smart');
    expect(useAppStore.getState().settings.hideTimerWhileSolving).toBe(false);

    await useAppStore.getState().setGyroEnabled(false);
    expect(useAppStore.getState().settings.gyroEnabled).toBe(false);
    expect(useAppStore.getState().quaternion).toBeNull();

    await useAppStore.getState().saveSettingsPatch({ hideTimerWhileSolving: true });
    expect(useAppStore.getState().settings.hideTimerWhileSolving).toBe(true);

    await useAppStore.getState().setCubeMode('regular');
    expect(useAppStore.getState().settings.cubeMode).toBe('regular');

    await useAppStore.getState().setCubeMode('smart');
    expect(useAppStore.getState().settings.cubeMode).toBe('smart');
  });
});
