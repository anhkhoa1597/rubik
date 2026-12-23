import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import type { GanCubeEvent } from 'gan-web-bluetooth';
import { SOLVED_FACELETS, applyAlg, isSolved } from '../../src/modules/cube-engine';
import {
  GanBleClient,
  MockGanCubeClient,
  computeRelativeQuaternion,
  createMacAddressProvider,
  normalizeMacAddress,
  type CubeMoveEvent,
  type SmartCubeEvent,
} from '../../src/modules/gan-ble';
import { loadCoreSubsets, resolveDirectionalCase } from '../../src/modules/alg-catalog';
import { TrainingRepController } from '../../src/modules/srs-training';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';

const testDbs: TrainerDb[] = [];

function freshDb(label: string): TrainerDb {
  const db = createTrainerDb(`gan-ble-sync-${label}-${Date.now()}-${Math.random()}`);
  testDbs.push(db);
  return db;
}

afterEach(async () => {
  vi.useRealTimers();
  await useAppStore.getState().disconnectSmartCube();
  while (testDbs.length > 0) {
    const db = testDbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('gan-ble: MAC validation & fallback provider', () => {
  it('normalizes valid MAC formats and rejects malformed addresses', () => {
    expect(normalizeMacAddress('ab:cd:ef:01:23:45')).toBe('AB:CD:EF:01:23:45');
    expect(normalizeMacAddress('ab-cd-ef-01-23-45')).toBe('AB:CD:EF:01:23:45');
    expect(normalizeMacAddress('abcdef012345')).toBe('AB:CD:EF:01:23:45');
    expect(normalizeMacAddress('ZZ:11:22:33:44:55')).toBeNull();
    expect(normalizeMacAddress('AB:CD')).toBeNull();
  });

  it('uses cached MAC immediately, defers to auto-discovery when unknown, and prompts on fallback', async () => {
    const cache = new Map<string, string>([['GAN-i4-1234', 'AA:BB:CC:DD:EE:01']]);
    const onManualMacRequest = vi.fn(async () => '11-22-33-44-55-66');
    const onMacResolved = vi.fn();

    const provider = createMacAddressProvider({
      lookupMac: async (name) => cache.get(name) ?? null,
      requestManualMac: onManualMacRequest,
      saveMac: async (name, mac) => {
        cache.set(name, mac);
        onMacResolved(name, mac);
      },
    });

    // Cached device returns immediately without fallback prompt
    const knownDevice = { id: 'dev-1', name: 'GAN-i4-1234' } as BluetoothDevice;
    expect(await provider(knownDevice, false)).toBe('AA:BB:CC:DD:EE:01');
    expect(onManualMacRequest).not.toHaveBeenCalled();

    // Unknown device first call -> returns null so gan-web-bluetooth tries watchAdvertisements
    const newDevice = { id: 'dev-2', name: 'GAN-i4-9999' } as BluetoothDevice;
    expect(await provider(newDevice, false)).toBeNull();
    expect(onManualMacRequest).not.toHaveBeenCalled();

    // Unknown device fallback call -> invokes manual prompt & persists normalized MAC
    expect(await provider(newDevice, true)).toBe('11:22:33:44:55:66');
    expect(onManualMacRequest).toHaveBeenCalledWith('GAN-i4-9999');
    expect(onMacResolved).toHaveBeenCalledWith('GAN-i4-9999', '11:22:33:44:55:66');
  });
});

describe('gan-ble: gyro quaternion drift zeroing', () => {
  it('zeroes an arbitrary orientation quaternion to identity [0, 0, 0, 1]', () => {
    const raw: readonly [number, number, number, number] = [0.5, 0.5, 0.5, 0.5];
    const rel = computeRelativeQuaternion(raw, raw);
    expect(rel[0]).toBeCloseTo(0, 5);
    expect(rel[1]).toBeCloseTo(0, 5);
    expect(rel[2]).toBeCloseTo(0, 5);
    expect(Math.abs(rel[3])).toBeCloseTo(1, 5);
  });
});

describe('gan-ble: MockGanCubeClient deterministic stream', () => {
  it('emits normalized quarter-turn moves, updates facelets, and resets cleanly', async () => {
    const client = new MockGanCubeClient();
    const events: SmartCubeEvent[] = [];
    const moves: CubeMoveEvent[] = [];

    const unsub = client.subscribe((ev) => {
      events.push(ev);
      if (ev.type === 'MOVE') moves.push(ev);
    });

    await client.connect();
    expect(client.getStatus()).toBe('connected');

    // Real GAN i4 hardware only sends quarter turns, so R2 expands to two R moves
    client.emitAlg("R U2 R'", { startTimestampMs: 1000, stepMs: 50 });

    expect(moves.map((m) => m.move)).toEqual(['R', 'U', 'U', "R'"]);
    expect(moves[0]?.hostTimestampMs).toBe(1000);
    expect(moves[1]?.hostTimestampMs).toBe(1050);
    expect(moves[3]?.direction).toBe(-1);
    expect(client.getFacelets()).toBe(applyAlg(SOLVED_FACELETS, "R U2 R'"));

    // Gyro drift reset zeroes current gyro orientation
    client.emitRawGyro([0, Math.SQRT1_2, 0, Math.SQRT1_2]);
    client.resetGyro();
    client.emitRawGyro([0, Math.SQRT1_2, 0, Math.SQRT1_2]);
    const lastGyro = [...events].reverse().find((e) => e.type === 'GYRO');
    expect(lastGyro?.type).toBe('GYRO');
    if (lastGyro?.type === 'GYRO') {
      expect(Math.abs(lastGyro.quaternion[3])).toBeCloseTo(1, 5);
    }

    await client.resetCube();
    expect(client.getFacelets()).toBe(SOLVED_FACELETS);

    await client.disconnect();
    expect(client.getStatus()).toBe('disconnected');
    unsub();
  });
});

function makeGanFaceletsEvent(facelets: string, serial: number): GanCubeEvent {
  return {
    type: 'FACELETS',
    serial,
    timestamp: Date.now(),
    facelets,
    state: { CP: [], CO: [], EP: [], EO: [] },
  };
}

function makeGanMoveEvent(
  face: 0 | 1 | 2 | 3 | 4 | 5,
  direction: 0 | 1,
  serial: number,
  cubeTimestamp: number | null = 1000,
): GanCubeEvent {
  const move = 'URFDLB'.charAt(face) + (direction === 1 ? "'" : '');
  return {
    type: 'MOVE',
    serial,
    timestamp: Date.now(),
    localTimestamp: cubeTimestamp !== null ? Date.now() : null,
    cubeTimestamp,
    face,
    direction,
    move,
  };
}

describe('gan-ble: Gen4 serial reconciliation for fast M/S/E bursts & 1Hz FACELETS', () => {
  it('holds ahead 0xED FACELETS while 0xD1 recovers dropped M-slice moves (zero double-application!)', () => {
    vi.useFakeTimers();
    const client = new GanBleClient();
    const emitted: SmartCubeEvent[] = [];
    client.subscribe((ev) => emitted.push(ev));

    // Start 1 physical M-slice (`R L'`) away from solved at serial 100
    const beforeM = applyAlg(SOLVED_FACELETS, "L R'");
    client.ingestGanEvent(makeGanFaceletsEvent(beforeM, 100));
    expect(client.getFacelets()).toBe(beforeM);

    // User executes M slice (`R` serial 101 dropped, `L'` serial 102 buffered inside Gen4 driver).
    // 1Hz 0xED FACELETS arrives FIRST with serial 102 = SOLVED_FACELETS!
    client.ingestGanEvent(makeGanFaceletsEvent(SOLVED_FACELETS, 102));

    // Must NOT overwrite facelets prematurely before 0xD1 flushes 101 & 102!
    expect(client.getFacelets()).toBe(beforeM);
    expect(emitted.filter((e) => e.type === 'FACELETS')).toHaveLength(1);

    // 90ms later, 0xD1 MOVE_HISTORY flushes serial 101 (R) and serial 102 (L')
    vi.advanceTimersByTime(90);
    client.ingestGanEvent(makeGanMoveEvent(1, 0, 101, null)); // R
    client.ingestGanEvent(makeGanMoveEvent(4, 1, 102, null)); // L'

    // Both moves apply cleanly on top of beforeM -> lands EXACTLY on SOLVED_FACELETS!
    expect(client.getFacelets()).toBe(SOLVED_FACELETS);
    expect(emitted.filter((e) => e.type === 'MOVE').map((e) => e.move)).toEqual(['R', "L'"]);

    // Advancing past the 320ms fallback timer does NOT emit spurious FACELETS because serial caught up
    vi.advanceTimersByTime(500);
    expect(emitted.filter((e) => e.type === 'FACELETS')).toHaveLength(1);
  });

  it('snaps authoritatively to SOLVED_FACELETS after 320ms if 0xD1 never returns, and ignores late duplicate moves', () => {
    vi.useFakeTimers();
    const client = new GanBleClient();
    const emitted: SmartCubeEvent[] = [];
    client.subscribe((ev) => emitted.push(ev));

    const beforeM = applyAlg(SOLVED_FACELETS, "L R'");
    client.ingestGanEvent(makeGanFaceletsEvent(beforeM, 100));

    // 1Hz 0xED FACELETS arrives with serial 102 = SOLVED, but 0xD1 never arrives
    client.ingestGanEvent(makeGanFaceletsEvent(SOLVED_FACELETS, 102));
    expect(client.getFacelets()).toBe(beforeM);

    // After 320ms fallback timeout -> snaps to SOLVED and emits authoritative FACELETS!
    vi.advanceTimersByTime(330);
    expect(client.getFacelets()).toBe(SOLVED_FACELETS);
    const faceletsEvents = emitted.filter((e) => e.type === 'FACELETS');
    expect(faceletsEvents).toHaveLength(2);
    expect(faceletsEvents[1]?.facelets).toBe(SOLVED_FACELETS);

    // Ultra-late duplicate moves for serial 101 & 102 arriving after snap are ignored (never re-scramble!)
    client.ingestGanEvent(makeGanMoveEvent(1, 0, 101, null));
    client.ingestGanEvent(makeGanMoveEvent(4, 1, 102, null));
    expect(client.getFacelets()).toBe(SOLVED_FACELETS);
    expect(emitted.filter((e) => e.type === 'MOVE')).toHaveLength(0);
  });

  it('ignores stale out-of-order 1Hz FACELETS behind latest applied move during fast bursts', () => {
    const client = new GanBleClient();
    const emitted: SmartCubeEvent[] = [];
    client.subscribe((ev) => emitted.push(ev));

    const startState = applyAlg(SOLVED_FACELETS, "U' R'");
    client.ingestGanEvent(makeGanFaceletsEvent(startState, 54));
    // Move 55 (R) and Move 56 (U) solve the cube
    client.ingestGanEvent(makeGanMoveEvent(1, 0, 55, 2000));
    const afterR = client.getFacelets();
    client.ingestGanEvent(makeGanMoveEvent(0, 0, 56, 2040));
    expect(client.getFacelets()).toBe(SOLVED_FACELETS);

    // Out-of-order 1Hz FACELETS from serial 55 arrives late -> MUST be ignored!
    client.ingestGanEvent(makeGanFaceletsEvent(afterR, 55));
    expect(client.getFacelets()).toBe(SOLVED_FACELETS);
    expect(emitted.filter((e) => e.type === 'FACELETS')).toHaveLength(1);
  });

  it('auto-stops an active Playground cube-triggered solve when authoritative FACELETS(SOLVED) arrives, but respects manual-hold solves', async () => {
    const db = freshDb('playground-facelets-finish');
    await useAppStore.getState().init(db);
    await useAppStore.getState().saveSettingsPatch({ inspectionEnabled: false });
    await useAppStore.getState().connectSmartCube(true);

    const mock = useAppStore.getState().client as MockGanCubeClient;
    useAppStore.getState().setScramble("R U R' U'");
    mock.emitAlg("R U R' U'", { startTimestampMs: 1000, stepMs: 20 });
    expect(useAppStore.getState().timerPhase).toBe('ready');

    // Start cube-triggered solve with first 3 moves (`U R U'`), simulating final `R'` dropped by BLE!
    // Hardware move span = 2 * 60ms = 120ms, while FACELETS(SOLVED) arrives 1,200ms later!
    mock.emitAlg("U R U'", { startTimestampMs: 2000, stepMs: 60 });
    expect(useAppStore.getState().timerPhase).toBe('solving');
    expect(useAppStore.getState().activeTimerTrigger).toBe('cube');
    expect(isSolved(useAppStore.getState().facelets)).toBe(false);

    // Authoritative GAN i4 0xED FACELETS(SOLVED) arrives -> MUST stop timer & exclude BLE wait delay!
    mock.setFacelets(SOLVED_FACELETS);

    await waitFor(() => {
      expect(useAppStore.getState().timerPhase).toBe('finished');
    });
    expect(useAppStore.getState().solves).toHaveLength(1);
    // Recorded duration uses hardware move span (120ms), NOT delayed wall-clock FACELETS arrival!
    expect(useAppStore.getState().solves[0]!.timeMs).toBe(120);

    // Manual-start solve (hold Space/Touch -> activeTimerTrigger === 'manual') must STILL wait for manual stop!
    useAppStore.getState().startTimerNow(false);
    expect(useAppStore.getState().timerPhase).toBe('solving');
    expect(useAppStore.getState().activeTimerTrigger).toBe('manual');
    mock.setFacelets(SOLVED_FACELETS);
    expect(useAppStore.getState().timerPhase).toBe('solving');
  });

  it('completes an executing TrainingRepController rep when authoritative FACELETS confirms solved and strips BLE wait delay', async () => {
    const cases = await loadCoreSubsets();
    const tPerm = cases.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const resolved = resolveDirectionalCase(tPerm, '0');

    const ctrl = new TrainingRepController({
      directionalCase: resolved,
      targetAlgMoves: resolved.variants[0]!.moves,
      targetExecMs: 2000,
      stage: 'learn',
      strictAlgMode: false,
    });
    ctrl.skipSetupToReady(1000);

    // Simulate user executing partial moves (1400ms -> 1900ms = 500ms exec), then final move dropped
    const afterOne = applyAlg(applyAlg(SOLVED_FACELETS, resolved.setup), 'R');
    const afterTwo = applyAlg(afterOne, 'U');
    ctrl.handleMove('R', afterOne, 1400);
    const mid = ctrl.handleMove('U', afterTwo, 1900);
    expect(mid.phase).toBe('executing');

    // Authoritative FACELETS snapshot arrives 1,300ms late (at 3200ms!) -> must strip BLE wait delay!
    const done = ctrl.syncFacelets(SOLVED_FACELETS, 3200);
    expect(done.phase).toBe('result');
    expect(done.result).not.toBeNull();
    // Should be 500ms + 50ms est. final turn = 550ms, NOT 1800ms!
    expect(done.result!.executionMs).toBe(550);
  });
});
