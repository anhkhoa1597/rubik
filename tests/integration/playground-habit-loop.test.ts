import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { waitFor } from '@testing-library/react';
import { resolveDirectionalCase } from '../../src/modules/alg-catalog';
import { MockGanCubeClient } from '../../src/modules/gan-ble';
import {
  createTrainerDb,
  toggleStarDirection,
  type TrainerDb,
} from '../../src/modules/storage-backup';
import { computeSessionStats, formatTimeMs } from '../../src/features/playground/stats';
import { useAppStore } from '../../src/stores/useAppStore';

const testDbs: TrainerDb[] = [];

function freshDb(label: string): TrainerDb {
  const db = createTrainerDb(`integ-pg-${label}-${Date.now()}-${Math.random()}`);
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

describe('playground stats engine', () => {
  it('computes WCA single and ao5 accurately with +2 and DNF handling', () => {
    const solves = [
      { id: '5', sessionId: 's', timestamp: 5, timeMs: 10000, penalty: 'none' as const, scramble: '', isSmartCube: false, stm: null, tps: null, habitDriftCount: 0 },
      { id: '4', sessionId: 's', timestamp: 4, timeMs: 9000, penalty: '+2' as const, scramble: '', isSmartCube: false, stm: null, tps: null, habitDriftCount: 0 }, // 11000
      { id: '3', sessionId: 's', timestamp: 3, timeMs: 8000, penalty: 'none' as const, scramble: '', isSmartCube: false, stm: null, tps: null, habitDriftCount: 0 },
      { id: '2', sessionId: 's', timestamp: 2, timeMs: 12000, penalty: 'dnf' as const, scramble: '', isSmartCube: false, stm: null, tps: null, habitDriftCount: 0 },
      { id: '1', sessionId: 's', timestamp: 1, timeMs: 9500, penalty: 'none' as const, scramble: '', isSmartCube: false, stm: null, tps: null, habitDriftCount: 0 },
    ];
    const rows = computeSessionStats(solves);
    const single = rows.find((r) => r.key === 'single')!;
    const ao5 = rows.find((r) => r.key === 'ao5')!;
    // Trimmed values: drop best (8000) and worst (DNF) -> mean(9500, 10000, 11000) = 10167ms
    expect(single.best).toBe(8000);
    expect(ao5.now).toBe(10167);
    expect(formatTimeMs(ao5.now)).toBe('10.16');
  });
});

describe('playground integration: GAN i4 solve -> Habit-Breaker -> SRS queue & U8 abort', () => {
  it('auto-detects habit_drift on a completed GAN i4 solve and queues case into SRS', async () => {
    const db = freshDb('habit-loop');
    await useAppStore.getState().init(db);

    const store = useAppStore.getState();
    const pllCase = store.coreCases.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name))!;
    const pll0 = resolveDirectionalCase(pllCase, '0');
    const savedAlg = pll0.variants[0]!.moves;

    // User stars PLL-T-perm::0 and sets dual cross mode for clean D-frame test
    await toggleStarDirection(db, pllCase.id, '0', true);
    await store.saveSettingsPatch({ crossColorMode: 'dual' });

    // Connect Mock GAN i4
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    // Set scramble to PLL T-perm setup and scramble the mock cube
    useAppStore.getState().setScramble(pll0.setup);
    mock.emitAlg(pll0.setup, { startTimestampMs: 1000, stepMs: 10 });
    expect(useAppStore.getState().timerPhase).toBe('ready');

    // Execute inefficient old-habit solve (6x Sexy Move + T-Perm) -> finishes solved
    const inefficient = `R U R' U' `.repeat(6) + savedAlg;
    mock.emitAlg(inefficient, { startTimestampMs: 2000, stepMs: 70 });

    // Wait deterministically for async stopTimerNow persistence to finish
    await waitFor(() => {
      expect(useAppStore.getState().solves).toHaveLength(1);
      expect(useAppStore.getState().habitQueueCount).toBe(1);
    });

    const after = useAppStore.getState();
    expect(after.solves).toHaveLength(1);
    expect(after.solves[0]?.habitDriftCount).toBe(1);
    expect(after.lastSolveDetail?.habitFindings[0]?.verdict).toBe('habit_drift');
    expect(after.habitQueueCount).toBe(1);

    const srsCard = await db.srsCards.get(pll0.directionalId);
    expect(srsCard?.habitFlagged).toBe(true);
    expect(srsCard?.habitDriftCount).toBe(1);
  });

  it('aborts an active Playground solve immediately on U8 without saving when u8AbortMode is cancel', async () => {
    const db = freshDb('u8-abort');
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    // Scramble cube first (as in a real solve) so U^4 does not hit solved state
    mock.emitAlg("R U F' D2 L B'", { startTimestampMs: 1000, stepMs: 20 });

    // Start solving manually on mock cube
    useAppStore.getState().startTimerNow(true);
    expect(useAppStore.getState().timerPhase).toBe('solving');

    // 7 clockwise U turns must NOT abort
    const t0 = 5000;
    for (let i = 0; i < 7; i++) {
      mock.emitQuarterMove('U', 1, t0 + i * 150);
    }
    expect(useAppStore.getState().timerPhase).toBe('solving');

    // 8th clockwise U turn (U8) immediately aborts!
    mock.emitQuarterMove('U', 1, t0 + 7 * 150);
    await new Promise((r) => setTimeout(r, 40));

    expect(useAppStore.getState().timerPhase).toBe('idle');
    expect(useAppStore.getState().solves).toHaveLength(0);
  });
});
