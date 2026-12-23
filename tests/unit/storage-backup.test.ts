import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  createTrainerDb,
  decodeBackupCode,
  encodeBackupCode,
  ensureDefaultSession,
  exportDatabaseSnapshot,
  getSettings,
  lookupDeviceMac,
  parseBackupJson,
  restoreBackupSnapshot,
  saveDeviceMac,
  saveSolveWithDetail,
  toggleStarDirection,
  updateSettings,
  type TrainerDb,
} from '../../src/modules/storage-backup';

const openDbs: TrainerDb[] = [];

function createTestDb(suffix: string): TrainerDb {
  const db = createTrainerDb(`test-cfop-db-${suffix}-${Date.now()}-${Math.random()}`);
  openDbs.push(db);
  return db;
}

afterEach(async () => {
  while (openDbs.length > 0) {
    const db = openDbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('storage-backup: Dexie v4 repositories', () => {
  it('bootstraps default session, persists settings, caches GAN i4 MAC, and stars 4-direction cases independently', async () => {
    const db = createTestDb('repos');
    const session = await ensureDefaultSession(db);
    expect(session.name).toBe('Default Session');

    // Settings persistence
    const initial = await getSettings(db);
    expect(initial.u8AbortMode).toBe(DEFAULT_APP_SETTINGS.u8AbortMode);
    await updateSettings(db, { u8AbortMode: 'dnf', habitStmThreshold: 2 });
    const updated = await getSettings(db);
    expect(updated.u8AbortMode).toBe('dnf');
    expect(updated.habitStmThreshold).toBe(2);

    // Device MAC persistence
    await saveDeviceMac(db, 'GAN-i4-7788', 'AA:BB:CC:DD:EE:FF');
    expect(await lookupDeviceMac(db, 'GAN-i4-7788')).toBe('AA:BB:CC:DD:EE:FF');

    // 4-direction star independence: starring F2L-27::BL does NOT star F2L-27::FR
    await toggleStarDirection(db, 'F2L-27', 'BL', true);
    const blPref = await db.algPreferences.get('F2L-27::BL');
    const frPref = await db.algPreferences.get('F2L-27::FR');
    expect(blPref?.starred).toBe(true);
    expect(frPref).toBeUndefined();
  });
});

describe('storage-backup: JSON File & CFOP1 Backup Code round-trip', () => {
  it('round-trips full database snapshot via JSON with zero data loss', async () => {
    const srcDb = createTestDb('json-src');
    const dstDb = createTestDb('json-dst');

    const session = await ensureDefaultSession(srcDb);
    await toggleStarDirection(srcDb, 'PLL-T', '180', true);
    await saveDeviceMac(srcDb, 'GAN-i4-0001', '11:22:33:44:55:66');
    await saveSolveWithDetail(
      srcDb,
      {
        id: 'solve-1',
        sessionId: session.id,
        timestamp: 1_700_000_000_000,
        timeMs: 8420,
        penalty: 'none',
        scramble: "R U R' U' F2 D L2",
        isSmartCube: true,
        stm: 48,
        tps: 5.7,
        habitDriftCount: 1,
      },
      {
        solveId: 'solve-1',
        moves: [{ move: 'R', timestampMs: 100 }],
        phases: [],
        habitFindings: [],
      },
    );

    const snapshot = await exportDatabaseSnapshot(srcDb);
    const jsonText = JSON.stringify(snapshot);
    const parsed = parseBackupJson(jsonText);

    const summary = await restoreBackupSnapshot(dstDb, parsed, 'replace');
    expect(summary.solves).toBe(1);
    expect(summary.algPreferences).toBe(1);

    expect((await dstDb.algPreferences.get('PLL-T::180'))?.starred).toBe(true);
    expect((await dstDb.solves.get('solve-1'))?.timeMs).toBe(8420);
    expect((await dstDb.solveDetails.get('solve-1'))?.moves).toHaveLength(1);
    expect(await lookupDeviceMac(dstDb, 'GAN-i4-0001')).toBe('11:22:33:44:55:66');
  });

  it('encodes and decodes compact CFOP1 backup code and rejects corrupted checksums', async () => {
    const srcDb = createTestDb('code-src');
    const dstDb = createTestDb('code-dst');

    await ensureDefaultSession(srcDb);
    await toggleStarDirection(srcDb, 'F2L-27', 'BL', true);
    await updateSettings(srcDb, { targetTps: 6.5 });

    const snapshot = await exportDatabaseSnapshot(srcDb);
    const code = await encodeBackupCode(snapshot);
    expect(code.startsWith('CFOP1')).toBe(true);

    const decoded = await decodeBackupCode(code);
    await restoreBackupSnapshot(dstDb, decoded, 'replace');
    expect((await dstDb.algPreferences.get('F2L-27::BL'))?.starred).toBe(true);
    expect((await getSettings(dstDb)).targetTps).toBe(6.5);

    // Tampered code must fail checksum verification
    const corrupted = `${code.slice(0, -4)}XXXX`;
    await expect(decodeBackupCode(corrupted)).rejects.toThrow(/checksum|hợp lệ/i);
  });

  it('smart-merges preferences and SRS cards by keeping the newer updatedAt timestamp', async () => {
    const dbA = createTestDb('merge-a');
    const dbB = createTestDb('merge-b');

    await dbA.algPreferences.put({
      directionalId: 'OLL-33::0',
      caseId: 'OLL-33',
      direction: '0',
      starred: true,
      selectedVariantId: 'v-new',
      customVariants: [],
      updatedAt: 2000,
    });

    await dbB.algPreferences.put({
      directionalId: 'OLL-33::0',
      caseId: 'OLL-33',
      direction: '0',
      starred: false,
      selectedVariantId: 'v-old',
      customVariants: [],
      updatedAt: 1000,
    });
    await dbB.algPreferences.put({
      directionalId: 'OLL-33::90',
      caseId: 'OLL-33',
      direction: '90',
      starred: true,
      selectedVariantId: 'v-90',
      customVariants: [],
      updatedAt: 1500,
    });

    const snapB = await exportDatabaseSnapshot(dbB);
    await restoreBackupSnapshot(dbA, snapB, 'merge');

    // Existing newer OLL-33::0 must NOT be overwritten by older B record
    const kept = await dbA.algPreferences.get('OLL-33::0');
    expect(kept?.selectedVariantId).toBe('v-new');
    expect(kept?.starred).toBe(true);

    // Missing OLL-33::90 from B must be merged into A
    const added = await dbA.algPreferences.get('OLL-33::90');
    expect(added?.starred).toBe(true);
  });
});
