import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PLAYGROUND_SCRAMBLE_SEED,
  createScrambleRng,
  generateCfopScramble,
  validateScramble333,
} from '../../src/modules/cube-engine';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';

const dbs: TrainerDb[] = [];

function freshDb(name: string): TrainerDb {
  const db = createTrainerDb(`seeded-scramble-${name}-${Date.now()}-${Math.random()}`);
  dbs.push(db);
  return db;
}

function simulatePageReloadReset() {
  useAppStore.setState({
    initialized: false,
    scramble: '',
    scrambleHistory: [],
    scrambleHistoryIdx: 0,
    scrambleFrontierIdx: 0,
    scrambleStreamCache: {},
    solves: [],
    timerPhase: 'idle',
  });
}

afterEach(async () => {
  await useAppStore.getState().disconnectSmartCube();
  simulatePageReloadReset();
  while (dbs.length > 0) {
    const db = dbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('Deterministic Seeded Playground Scramble Queue', () => {
  it('produces identical deterministic WCA scrambles for the same (seed, index) across runs', async () => {
    const s0a = await generateCfopScramble({
      preset: 'wca',
      crossColorMode: 'white',
      rng: createScrambleRng(DEFAULT_PLAYGROUND_SCRAMBLE_SEED, 'wca:white', 0),
    });
    const s0b = await generateCfopScramble({
      preset: 'wca',
      crossColorMode: 'white',
      rng: createScrambleRng(DEFAULT_PLAYGROUND_SCRAMBLE_SEED, 'wca:white', 0),
    });
    const s1 = await generateCfopScramble({
      preset: 'wca',
      crossColorMode: 'white',
      rng: createScrambleRng(DEFAULT_PLAYGROUND_SCRAMBLE_SEED, 'wca:white', 1),
    });

    expect(validateScramble333(s0a)).toBe(true);
    expect(validateScramble333(s1)).toBe(true);
    expect(s0a).toBe(s0b);
    expect(s1).not.toBe(s0a);
  }, 20000);

  it('preserves the exact scramble across page reloads and steps cleanly Left (<) and Right (>)', async () => {
    const db = freshDb('reload-nav');
    await useAppStore.getState().init(db);

    const s0 = useAppStore.getState().scramble;
    expect(validateScramble333(s0)).toBe(true);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(0);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(0);

    // Reload #1 while still on scramble #1 -> exact same scramble!
    simulatePageReloadReset();
    await useAppStore.getState().init(db);
    expect(useAppStore.getState().scramble).toBe(s0);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(0);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(0);

    // Step Right (>) 3 times: s0 -> s1 -> s2 -> s3
    await useAppStore.getState().nextScramble();
    const s1 = useAppStore.getState().scramble;
    await useAppStore.getState().nextScramble();
    const s2 = useAppStore.getState().scramble;
    await useAppStore.getState().nextScramble();
    const s3 = useAppStore.getState().scramble;

    expect(new Set([s0, s1, s2, s3]).size).toBe(4);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(3);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(3);

    // Step Left (<) twice: s3 -> s2 -> s1 (frontier stays 3!)
    useAppStore.getState().prevScramble();
    expect(useAppStore.getState().scramble).toBe(s2);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(2);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(3);

    useAppStore.getState().prevScramble();
    expect(useAppStore.getState().scramble).toBe(s1);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(1);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(3);

    // Allow fire-and-forget DB cursor persistence to flush, then reload!
    await new Promise((r) => setTimeout(r, 40));
    simulatePageReloadReset();
    await useAppStore.getState().init(db);

    expect(useAppStore.getState().scramble).toBe(s1);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(1);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(3);

    // Step Right (>) walks back through s2 -> s3 -> new s4!
    await useAppStore.getState().nextScramble();
    expect(useAppStore.getState().scramble).toBe(s2);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(3);

    await useAppStore.getState().nextScramble();
    expect(useAppStore.getState().scramble).toBe(s3);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(3);

    await useAppStore.getState().nextScramble();
    const s4 = useAppStore.getState().scramble;
    expect(s4).not.toBe(s3);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(4);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(4);
  }, 25000);

  it('jumps to frontier + 1 (NOT old + 1) when solving an earlier scramble after stepping Left multiple times', async () => {
    const db = freshDb('frontier-jump');
    await useAppStore.getState().init(db);

    const s0 = useAppStore.getState().scramble;
    await useAppStore.getState().nextScramble(); // idx 1
    const s1 = useAppStore.getState().scramble;
    await useAppStore.getState().nextScramble(); // idx 2
    const s2 = useAppStore.getState().scramble;
    await useAppStore.getState().nextScramble(); // idx 3
    await useAppStore.getState().nextScramble(); // idx 4 (frontier = 4)
    const s4 = useAppStore.getState().scramble;

    expect(useAppStore.getState().scrambleFrontierIdx).toBe(4);

    // Click Left (<) 3 times back to s1 (cursor = 1, frontier = 4)
    useAppStore.getState().prevScramble(); // 3
    useAppStore.getState().prevScramble(); // 2
    useAppStore.getState().prevScramble(); // 1
    expect(useAppStore.getState().scramble).toBe(s1);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(1);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(4);

    // Complete a solve on the old scramble `s1`!
    useAppStore.getState().startTimerNow(false);
    await new Promise((r) => setTimeout(r, 30));
    await useAppStore.getState().stopTimerNow(false);

    const afterSolve = useAppStore.getState();
    // Saved solve stores the actual old scramble we just solved (`s1`)
    expect(afterSolve.solves[0]?.scramble).toBe(s1);
    // Next active scramble MUST be index 5 (frontier + 1), NEVER s2 (cursor + 1)!
    expect(afterSolve.scrambleHistoryIdx).toBe(5);
    expect(afterSolve.scrambleFrontierIdx).toBe(5);
    expect(afterSolve.scramble).not.toBe(s2);
    expect(afterSolve.scramble).not.toBe(s4);
    expect(afterSolve.scramble).not.toBe(s0);

    const s5 = afterSolve.scramble;

    // Reloading after solving stays pinned on s5 (index 5)!
    simulatePageReloadReset();
    await useAppStore.getState().init(db);
    expect(useAppStore.getState().scramble).toBe(s5);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(5);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(5);

    // Clicking Left (<) from s5 returns cleanly to s4 (previous frontier)!
    useAppStore.getState().prevScramble();
    expect(useAppStore.getState().scramble).toBe(s4);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(4);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(5);
  }, 25000);

  it('keeps the exact same scramble when aborting with cancel, and preserves independent cursors per CFOP preset', async () => {
    const db = freshDb('abort-and-preset');
    await useAppStore.getState().init(db);

    await useAppStore.getState().nextScramble(); // WCA index 1
    const wca1 = useAppStore.getState().scramble;

    // Abort with u8AbortMode = 'cancel' -> does NOT advance scramble!
    await useAppStore.getState().saveSettingsPatch({ u8AbortMode: 'cancel' });
    useAppStore.getState().startTimerNow(false);
    await useAppStore.getState().abortActiveSolve('U8');
    expect(useAppStore.getState().scramble).toBe(wca1);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(1);
    expect(useAppStore.getState().scrambleFrontierIdx).toBe(1);

    // Switch preset to PLL -> starts at PLL index 0, advance to PLL index 1
    await useAppStore.getState().setSessionScramblePreset('pll');
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(0);
    await useAppStore.getState().nextScramble();
    const pll1 = useAppStore.getState().scramble;
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(1);

    // Switch back to WCA -> restores exact WCA index 1 (`wca1`)!
    await useAppStore.getState().setSessionScramblePreset('wca');
    expect(useAppStore.getState().scramble).toBe(wca1);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(1);

    // Switch back to PLL -> restores exact PLL index 1 (`pll1`)!
    await useAppStore.getState().setSessionScramblePreset('pll');
    expect(useAppStore.getState().scramble).toBe(pll1);
    expect(useAppStore.getState().scrambleHistoryIdx).toBe(1);
  }, 25000);
});
