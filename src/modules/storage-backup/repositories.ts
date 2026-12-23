import { type DirectionId } from '../cube-engine';
import { mergeGestureConfig } from '../gesture-engine';
import {
  DEFAULT_APP_SETTINGS,
  type AlgPreferenceRecord,
  type AppSettings,
  type CustomAlgVariantRecord,
  type SessionRecord,
  type SolveDetailRecord,
  type SolvePenalty,
  type SolveRecord,
  type TrainerDb,
  type TrainingDeckRecord,
} from './db';

const SETTINGS_KEY = 'app-settings';

/**
 * Default number of most recent solves whose full GAN i4 IMU `gyroFrames` stream
 * is kept in IndexedDB. Older solves are automatically pruned unless they are
 * protected Personal Best / milestone solves (Single Best, Top 3 per session,
 * Best Ao5 window, Best Ao12 window). `moves`, `phases`, and `habitFindings`
 * are NEVER pruned.
 */
export const DEFAULT_GYRO_RETENTION_LATEST = 100;

function getEffectiveSolveTimeMs(solve: Pick<SolveRecord, 'timeMs' | 'penalty'>): number {
  if (solve.penalty === 'dnf') return Number.POSITIVE_INFINITY;
  return solve.penalty === '+2' ? solve.timeMs + 2000 : solve.timeMs;
}

function computeTrimmedWindowAvgMs(times: readonly number[], windowSize: number): number | null {
  if (times.length < windowSize) return null;
  const trim = Math.ceil(windowSize * 0.05);
  const sorted = [...times].sort((a, b) => a - b);
  const trimmed = sorted.slice(trim, windowSize - trim);
  if (trimmed.some((v) => !Number.isFinite(v))) return Number.POSITIVE_INFINITY;
  const sum = trimmed.reduce((acc, v) => acc + v, 0);
  return Math.round(sum / trimmed.length);
}

/**
 * Collects solve IDs that represent Personal Best / milestone achievements whose
 * real GAN i4 `gyroFrames` should be preserved permanently even after dropping
 * out of the latest N solves window:
 * - Overall Top 3 fastest valid singles across all sessions
 * - Per-session Top 3 fastest valid singles
 * - Every solve inside each session's fastest valid Best Ao5 window
 * - Every solve inside each session's fastest valid Best Ao12 window
 */
export function collectProtectedPbSolveIds(solves: readonly SolveRecord[]): Set<string> {
  const protectedIds = new Set<string>();
  if (solves.length === 0) return protectedIds;

  // 1. Overall Top 3 valid singles
  const validOverall = solves
    .map((s) => ({ s, eff: getEffectiveSolveTimeMs(s) }))
    .filter((entry) => Number.isFinite(entry.eff))
    .sort((a, b) => (a.eff !== b.eff ? a.eff - b.eff : b.s.timestamp - a.s.timestamp));
  for (const entry of validOverall.slice(0, 3)) {
    protectedIds.add(entry.s.id);
  }

  // 2. Group by session (newest-first per session)
  const bySession = new Map<string, SolveRecord[]>();
  for (const solve of solves) {
    const bucket = bySession.get(solve.sessionId);
    if (bucket) bucket.push(solve);
    else bySession.set(solve.sessionId, [solve]);
  }

  for (const sessionSolves of bySession.values()) {
    const newestFirst = [...sessionSolves].sort((a, b) => b.timestamp - a.timestamp);

    // 2a. Per-session Top 3 valid singles
    const validSession = newestFirst
      .map((s) => ({ s, eff: getEffectiveSolveTimeMs(s) }))
      .filter((entry) => Number.isFinite(entry.eff))
      .sort((a, b) => (a.eff !== b.eff ? a.eff - b.eff : b.s.timestamp - a.s.timestamp));
    for (const entry of validSession.slice(0, 3)) {
      protectedIds.add(entry.s.id);
    }

    // 2b. Per-session Best Ao5 and Best Ao12 windows
    const effTimes = newestFirst.map(getEffectiveSolveTimeMs);
    for (const windowSize of [5, 12] as const) {
      if (newestFirst.length < windowSize) continue;
      let bestAvg = Number.POSITIVE_INFINITY;
      let bestStart = -1;
      for (let start = 0; start <= newestFirst.length - windowSize; start++) {
        const avg = computeTrimmedWindowAvgMs(effTimes.slice(start, start + windowSize), windowSize);
        if (avg !== null && Number.isFinite(avg) && avg < bestAvg) {
          bestAvg = avg;
          bestStart = start;
        }
      }
      if (bestStart >= 0) {
        for (let i = bestStart; i < bestStart + windowSize; i++) {
          protectedIds.add(newestFirst[i]!.id);
        }
      }
    }
  }

  return protectedIds;
}

/**
 * Strips bulky `gyroFrames` from `solveDetails` older than `keepLatest` (default 100),
 * while preserving `gyroFrames` permanently for all Personal Best / milestone solves
 * (Top 3 Singles overall & per session, Best Ao5, Best Ao12) and always keeping
 * `moves`, `phases`, and `habitFindings` 100% intact for every solve.
 *
 * Returns the number of solve detail records pruned.
 */
export async function pruneOldGyroFrames(
  db: TrainerDb,
  options?: { keepLatest?: number },
): Promise<number> {
  const keepLatest = Math.max(0, options?.keepLatest ?? DEFAULT_GYRO_RETENTION_LATEST);
  const totalSolves = await db.solves.count();
  if (totalSolves <= keepLatest) return 0;

  const allSolvesNewestFirst = await db.solves.orderBy('timestamp').reverse().toArray();
  const protectedIds = collectProtectedPbSolveIds(allSolvesNewestFirst);
  for (const recent of allSolvesNewestFirst.slice(0, keepLatest)) {
    protectedIds.add(recent.id);
  }

  const candidateIds = allSolvesNewestFirst
    .slice(keepLatest)
    .map((s) => s.id)
    .filter((id) => !protectedIds.has(id));
  if (candidateIds.length === 0) return 0;

  const existingDetails = await db.solveDetails.bulkGet(candidateIds);
  const toUpdate: SolveDetailRecord[] = [];
  for (const rec of existingDetails) {
    if (rec && rec.gyroFrames && rec.gyroFrames.length > 0) {
      const { gyroFrames: _dropped, ...preserved } = rec;
      void _dropped;
      toUpdate.push(preserved);
    }
  }

  if (toUpdate.length > 0) {
    await db.solveDetails.bulkPut(toUpdate);
  }
  return toUpdate.length;
}

export async function ensureDefaultSession(db: TrainerDb): Promise<SessionRecord> {
  const existing = await db.sessions.get(DEFAULT_APP_SETTINGS.activeSessionId);
  if (existing) return existing;

  const all = await db.sessions.toArray();
  if (all.length > 0) return all[0]!;

  const created: SessionRecord = {
    id: DEFAULT_APP_SETTINGS.activeSessionId,
    name: 'Default Session',
    createdAt: Date.now(),
    inspectionEnabled: false,
  };
  await db.sessions.put(created);
  return created;
}

export async function getSettings(db: TrainerDb): Promise<AppSettings> {
  const entry = await db.settings.get(SETTINGS_KEY);
  const raw = (entry?.value ?? {}) as Partial<AppSettings>;
  return {
    ...DEFAULT_APP_SETTINGS,
    ...raw,
    gestureConfig: mergeGestureConfig(raw.gestureConfig),
  };
}

export async function updateSettings(
  db: TrainerDb,
  patch: Partial<AppSettings>,
): Promise<AppSettings> {
  const current = await getSettings(db);
  const next: AppSettings = {
    ...current,
    ...patch,
    gestureConfig: patch.gestureConfig
      ? mergeGestureConfig(patch.gestureConfig)
      : current.gestureConfig,
  };
  await db.settings.put({ key: SETTINGS_KEY, value: next });
  return next;
}

export async function lookupDeviceMac(
  db: TrainerDb,
  deviceName: string,
  deviceId?: string,
): Promise<string | null> {
  if (deviceId) {
    const byId = await db.devices.get(deviceId);
    if (byId?.macAddress) return byId.macAddress;
  }
  const byName = await db.devices.where('name').equals(deviceName).first();
  return byName?.macAddress ?? null;
}

export async function saveDeviceMac(
  db: TrainerDb,
  deviceName: string,
  macAddress: string,
  deviceId?: string,
): Promise<void> {
  const existing = await db.devices.where('name').equals(deviceName).first();
  const id = deviceId ?? existing?.id ?? `dev-${deviceName}`;
  await db.devices.put({
    id,
    name: deviceName,
    macAddress,
    lastConnectedAt: Date.now(),
  });
}

export function makeDirectionalId(caseId: string, direction: DirectionId): string {
  return `${caseId}::${direction}`;
}

export async function toggleStarDirection(
  db: TrainerDb,
  caseId: string,
  direction: DirectionId,
  forceValue?: boolean,
): Promise<AlgPreferenceRecord> {
  const directionalId = makeDirectionalId(caseId, direction);
  const existing = await db.algPreferences.get(directionalId);
  const next: AlgPreferenceRecord = existing
    ? {
        ...existing,
        starred: forceValue ?? !existing.starred,
        updatedAt: Date.now(),
      }
    : {
        directionalId,
        caseId,
        direction,
        starred: forceValue ?? true,
        selectedVariantId: null,
        customVariants: [],
        updatedAt: Date.now(),
      };
  await db.algPreferences.put(next);
  return next;
}

export async function setSelectedVariant(
  db: TrainerDb,
  caseId: string,
  direction: DirectionId,
  variantId: string,
): Promise<AlgPreferenceRecord> {
  const directionalId = makeDirectionalId(caseId, direction);
  const existing = await db.algPreferences.get(directionalId);
  const next: AlgPreferenceRecord = existing
    ? {
        ...existing,
        selectedVariantId: variantId,
        updatedAt: Date.now(),
      }
    : {
        directionalId,
        caseId,
        direction,
        starred: false,
        selectedVariantId: variantId,
        customVariants: [],
        updatedAt: Date.now(),
      };
  await db.algPreferences.put(next);
  return next;
}

export async function upsertCustomVariant(
  db: TrainerDb,
  caseId: string,
  direction: DirectionId,
  variant: CustomAlgVariantRecord,
  selectIt = true,
): Promise<AlgPreferenceRecord> {
  const directionalId = makeDirectionalId(caseId, direction);
  const existing = await db.algPreferences.get(directionalId);
  const customVariants = existing
    ? [...existing.customVariants.filter((v) => v.id !== variant.id), variant]
    : [variant];

  const next: AlgPreferenceRecord = {
    directionalId,
    caseId,
    direction,
    starred: existing?.starred ?? false,
    selectedVariantId: selectIt ? variant.id : (existing?.selectedVariantId ?? null),
    customVariants,
    personalNote: existing?.personalNote,
    updatedAt: Date.now(),
  };
  await db.algPreferences.put(next);
  return next;
}

export async function saveSolveWithDetail(
  db: TrainerDb,
  solve: SolveRecord,
  detail?: SolveDetailRecord,
): Promise<void> {
  await db.transaction('rw', db.solves, db.solveDetails, async () => {
    await db.solves.put(solve);
    if (detail) {
      await db.solveDetails.put(detail);
    }
  });
  if (detail?.gyroFrames && detail.gyroFrames.length > 0) {
    await pruneOldGyroFrames(db);
  }
}

export async function updateSolvePenalty(
  db: TrainerDb,
  solveId: string,
  penalty: SolvePenalty,
): Promise<void> {
  await db.solves.update(solveId, { penalty });
}

export async function deleteSolve(db: TrainerDb, solveId: string): Promise<void> {
  await db.transaction('rw', db.solves, db.solveDetails, async () => {
    await db.solves.delete(solveId);
    await db.solveDetails.delete(solveId);
  });
}

export async function deleteSolvesBulk(db: TrainerDb, solveIds: readonly string[]): Promise<void> {
  if (solveIds.length === 0) return;
  await db.transaction('rw', db.solves, db.solveDetails, async () => {
    await db.solves.bulkDelete([...solveIds]);
    await db.solveDetails.bulkDelete([...solveIds]);
  });
}

export async function clearSessionSolves(db: TrainerDb, sessionId: string): Promise<number> {
  let deletedCount = 0;
  await db.transaction('rw', db.solves, db.solveDetails, async () => {
    const solves = await db.solves.where('sessionId').equals(sessionId).toArray();
    const ids = solves.map((s) => s.id);
    deletedCount = ids.length;
    if (ids.length > 0) {
      await db.solves.bulkDelete(ids);
      await db.solveDetails.bulkDelete(ids);
    }
  });
  return deletedCount;
}

export async function deleteSessionWithSolves(db: TrainerDb, sessionId: string): Promise<void> {
  await db.transaction('rw', db.sessions, db.solves, db.solveDetails, async () => {
    const solves = await db.solves.where('sessionId').equals(sessionId).toArray();
    const ids = solves.map((s) => s.id);
    if (ids.length > 0) {
      await db.solves.bulkDelete(ids);
      await db.solveDetails.bulkDelete(ids);
    }
    await db.sessions.delete(sessionId);
  });
}

export async function resetCaseLearningProgress(
  db: TrainerDb,
  directionalId: string,
): Promise<void> {
  await db.transaction('rw', db.srsCards, db.reviewLogs, async () => {
    await db.srsCards.delete(directionalId);
    await db.reviewLogs.where('directionalId').equals(directionalId).delete();
  });
}

export async function listSolvesBySession(
  db: TrainerDb,
  sessionId: string,
): Promise<SolveRecord[]> {
  return db.solves.where('sessionId').equals(sessionId).reverse().sortBy('timestamp');
}

export async function listAllSolves(db: TrainerDb): Promise<SolveRecord[]> {
  return db.solves.orderBy('timestamp').reverse().toArray();
}

/**
 * Returns all persisted solves excluding any session marked as `incognito` (Ẩn danh),
 * guaranteeing incognito sessions never contaminate History, Insights, or SRS analytics.
 */
export async function listRecordedSolves(db: TrainerDb): Promise<SolveRecord[]> {
  const [sessions, solves] = await Promise.all([
    db.sessions.toArray(),
    db.solves.orderBy('timestamp').reverse().toArray(),
  ]);
  const incognitoIds = new Set(sessions.filter((s) => s.incognito).map((s) => s.id));
  if (incognitoIds.size === 0) return solves;
  return solves.filter((s) => !incognitoIds.has(s.sessionId));
}

export async function listTrainingDecks(db: TrainerDb): Promise<TrainingDeckRecord[]> {
  return db.trainingDecks.orderBy('updatedAt').reverse().toArray();
}

export async function saveTrainingDeck(
  db: TrainerDb,
  deck: TrainingDeckRecord,
): Promise<TrainingDeckRecord> {
  const normalized: TrainingDeckRecord = {
    ...deck,
    name: deck.name.trim() || 'Phiên tập riêng',
    directionalIds: Array.from(new Set(deck.directionalIds)),
    drillCount: Math.max(1, Math.min(50, Math.round(deck.drillCount || 3))),
    updatedAt: Date.now(),
  };
  await db.trainingDecks.put(normalized);
  return normalized;
}

export async function deleteTrainingDeck(db: TrainerDb, deckId: string): Promise<void> {
  await db.trainingDecks.delete(deckId);
}

export async function snoozeSrsCard(
  db: TrainerDb,
  directionalId: string,
  durationMs = 3 * 86_400_000,
): Promise<void> {
  const existing = await db.srsCards.get(directionalId);
  if (!existing) return;
  const now = Date.now();
  await db.srsCards.put({
    ...existing,
    snoozedUntil: now + Math.max(60_000, durationMs),
    updatedAt: now,
  });
}
