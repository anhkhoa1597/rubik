import {
  type AlgPreferenceRecord,
  type CustomCaseRecord,
  type DeviceRecord,
  type ReviewLogRecord,
  type SessionRecord,
  type SettingsEntry,
  type SolveDetailRecord,
  type SolveRecord,
  type SrsCardRecord,
  type TrainerDb,
  type TrainingDeckRecord,
} from './db';

export const BACKUP_SCHEMA_VERSION = 1;
const BACKUP_APP_ID = 'cfop-gan-i4-trainer';

export interface BackupDataPayload {
  sessions: SessionRecord[];
  solves: SolveRecord[];
  solveDetails: SolveDetailRecord[];
  algPreferences: AlgPreferenceRecord[];
  customCases: CustomCaseRecord[];
  srsCards: SrsCardRecord[];
  reviewLogs: ReviewLogRecord[];
  devices: DeviceRecord[];
  settings: SettingsEntry[];
  trainingDecks?: TrainingDeckRecord[];
}

export interface BackupSnapshot {
  schemaVersion: number;
  app: string;
  exportedAt: string;
  data: BackupDataPayload;
}

export interface RestoreSummary {
  sessions: number;
  solves: number;
  algPreferences: number;
  customCases: number;
  srsCards: number;
  reviewLogs: number;
  devices: number;
  trainingDecks: number;
}

export interface EncodeBackupCodeOptions {
  includeSolveDetails?: boolean;
  maxRecentSolves?: number;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Hex(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    const idx = (crc ^ bytes[i]!) & 0xff;
    crc = CRC32_TABLE[idx]! ^ (crc >>> 8);
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padLen = (4 - (b64url.length % 4)) % 4;
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function readStreamBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function deflateBytes(input: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const writePromise = writer.write(input as BufferSource).then(() => writer.close());
  const [result] = await Promise.all([readStreamBytes(cs.readable), writePromise]);
  return result;
}

async function inflateBytes(input: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const writePromise = writer.write(input as BufferSource).then(() => writer.close());
  const [result] = await Promise.all([readStreamBytes(ds.readable), writePromise]);
  return result;
}

export async function exportDatabaseSnapshot(db: TrainerDb): Promise<BackupSnapshot> {
  const [
    sessions,
    solves,
    solveDetails,
    algPreferences,
    customCases,
    srsCards,
    reviewLogs,
    devices,
    settings,
    trainingDecks,
  ] = await Promise.all([
    db.sessions.toArray(),
    db.solves.toArray(),
    db.solveDetails.toArray(),
    db.algPreferences.toArray(),
    db.customCases.toArray(),
    db.srsCards.toArray(),
    db.reviewLogs.toArray(),
    db.devices.toArray(),
    db.settings.toArray(),
    db.trainingDecks.toArray(),
  ]);

  const incognitoSessionIds = new Set(sessions.filter((s) => s.incognito).map((s) => s.id));
  const recordedSolves =
    incognitoSessionIds.size === 0
      ? solves
      : solves.filter((s) => !incognitoSessionIds.has(s.sessionId));
  const recordedSolveIds = new Set(recordedSolves.map((s) => s.id));
  const recordedSolveDetails =
    incognitoSessionIds.size === 0
      ? solveDetails
      : solveDetails.filter((d) => recordedSolveIds.has(d.solveId));

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: BACKUP_APP_ID,
    exportedAt: new Date().toISOString(),
    data: {
      sessions,
      solves: recordedSolves,
      solveDetails: recordedSolveDetails,
      algPreferences,
      customCases,
      srsCards,
      reviewLogs,
      devices,
      settings,
      trainingDecks,
    },
  };
}

export function validateBackupSnapshot(raw: unknown): BackupSnapshot {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Dữ liệu sao lưu không hợp lệ (không phải JSON object).');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.app !== BACKUP_APP_ID) {
    throw new Error('File/mã sao lưu không thuộc ứng dụng CFOP GAN i4 Trainer.');
  }
  if (typeof obj.schemaVersion !== 'number' || obj.schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new Error(`Phiên bản sao lưu không được hỗ trợ (${String(obj.schemaVersion)}).`);
  }
  const data = obj.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object') {
    throw new Error('Thiếu trường data trong bản sao lưu.');
  }
  const requiredArrays = [
    'sessions',
    'solves',
    'algPreferences',
    'srsCards',
    'devices',
    'settings',
  ] as const;
  for (const key of requiredArrays) {
    if (!Array.isArray(data[key])) {
      throw new Error(`Trường ${key} trong bản sao lưu không hợp lệ.`);
    }
  }

  return {
    schemaVersion: obj.schemaVersion,
    app: obj.app,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    data: {
      sessions: data.sessions as SessionRecord[],
      solves: data.solves as SolveRecord[],
      solveDetails: Array.isArray(data.solveDetails) ? (data.solveDetails as SolveDetailRecord[]) : [],
      algPreferences: data.algPreferences as AlgPreferenceRecord[],
      customCases: Array.isArray(data.customCases) ? (data.customCases as CustomCaseRecord[]) : [],
      srsCards: data.srsCards as SrsCardRecord[],
      reviewLogs: Array.isArray(data.reviewLogs) ? (data.reviewLogs as ReviewLogRecord[]) : [],
      devices: data.devices as DeviceRecord[],
      settings: data.settings as SettingsEntry[],
      trainingDecks: Array.isArray(data.trainingDecks)
        ? (data.trainingDecks as TrainingDeckRecord[])
        : [],
    },
  };
}

export function parseBackupJson(rawText: string): BackupSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('File sao lưu không phải định dạng JSON hợp lệ.');
  }
  return validateBackupSnapshot(parsed);
}

/**
 * Encodes a backup snapshot into a compact copy-paste code (`CFOP1Z:<crc32>.<base64url>`
 * or `CFOP1R:<crc32>.<base64url>` if CompressionStream is unavailable).
 */
export async function encodeBackupCode(
  snapshot: BackupSnapshot,
  options: EncodeBackupCodeOptions = {},
): Promise<string> {
  const { includeSolveDetails = false, maxRecentSolves = 200 } = options;

  const sortedSolves = [...snapshot.data.solves]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, maxRecentSolves);
  const keptIds = new Set(sortedSolves.map((s) => s.id));

  const compactSnapshot: BackupSnapshot = {
    ...snapshot,
    data: {
      ...snapshot.data,
      solves: sortedSolves,
      solveDetails: includeSolveDetails
        ? snapshot.data.solveDetails.filter((d) => keptIds.has(d.solveId))
        : [],
    },
  };

  const utf8 = new TextEncoder().encode(JSON.stringify(compactSnapshot));

  if (typeof CompressionStream !== 'undefined') {
    const compressed = await deflateBytes(utf8);
    const checksum = crc32Hex(compressed);
    return `CFOP1Z:${checksum}.${bytesToBase64Url(compressed)}`;
  }

  const checksum = crc32Hex(utf8);
  return `CFOP1R:${checksum}.${bytesToBase64Url(utf8)}`;
}

export async function decodeBackupCode(rawCode: string): Promise<BackupSnapshot> {
  const trimmed = rawCode.trim().replace(/\s+/g, '');
  const match = /^(CFOP1Z|CFOP1R):([0-9a-fA-F]{8})\.([A-Za-z0-9\-_]+)$/.exec(trimmed);
  if (!match) {
    throw new Error('Mã sao lưu không hợp lệ (phải bắt đầu bằng CFOP1Z: hoặc CFOP1R:).');
  }

  const mode = match[1]!;
  const expectedCrc = match[2]!.toLowerCase();
  const payloadB64 = match[3]!;

  let wireBytes: Uint8Array;
  try {
    wireBytes = base64UrlToBytes(payloadB64);
  } catch {
    throw new Error('Không thể giải mã Base64 của mã sao lưu.');
  }

  const actualCrc = crc32Hex(wireBytes);
  if (actualCrc !== expectedCrc) {
    throw new Error('Checksum mã sao lưu không khớp — mã đã bị sửa hoặc cắt thiếu.');
  }

  let bytes: Uint8Array;
  try {
    bytes = mode === 'CFOP1Z' ? await inflateBytes(wireBytes) : wireBytes;
  } catch {
    throw new Error('Không thể giải nén dữ liệu sao lưu.');
  }

  const jsonText = new TextDecoder().decode(bytes);
  return parseBackupJson(jsonText);
}

export async function restoreBackupSnapshot(
  db: TrainerDb,
  snapshot: BackupSnapshot,
  mode: 'replace' | 'merge',
): Promise<RestoreSummary> {
  const d = snapshot.data;
  const trainingDecks = d.trainingDecks ?? [];

  await db.transaction(
    'rw',
    [
      db.sessions,
      db.solves,
      db.solveDetails,
      db.algPreferences,
      db.customCases,
      db.srsCards,
      db.reviewLogs,
      db.devices,
      db.settings,
      db.trainingDecks,
    ],
    async () => {
      if (mode === 'replace') {
        await Promise.all([
          db.sessions.clear(),
          db.solves.clear(),
          db.solveDetails.clear(),
          db.algPreferences.clear(),
          db.customCases.clear(),
          db.srsCards.clear(),
          db.reviewLogs.clear(),
          db.devices.clear(),
          db.settings.clear(),
          db.trainingDecks.clear(),
        ]);
        await Promise.all([
          db.sessions.bulkPut(d.sessions),
          db.solves.bulkPut(d.solves),
          db.solveDetails.bulkPut(d.solveDetails),
          db.algPreferences.bulkPut(d.algPreferences),
          db.customCases.bulkPut(d.customCases),
          db.srsCards.bulkPut(d.srsCards),
          db.reviewLogs.bulkPut(
            d.reviewLogs.map((l) => ({
              directionalId: l.directionalId,
              timestamp: l.timestamp,
              rating: l.rating,
              recogMs: l.recogMs,
              execMs: l.execMs,
              source: l.source,
            })),
          ),
          db.devices.bulkPut(d.devices),
          db.settings.bulkPut(d.settings),
          db.trainingDecks.bulkPut(trainingDecks),
        ]);
        return;
      }

      // Smart Merge mode: preserve newer timestamps on preferences, custom cases, SRS cards, and training decks
      await db.sessions.bulkPut(d.sessions);
      await db.solves.bulkPut(d.solves);
      await db.solveDetails.bulkPut(d.solveDetails);
      await db.devices.bulkPut(d.devices);
      await db.settings.bulkPut(d.settings);

      for (const deck of trainingDecks) {
        const existing = await db.trainingDecks.get(deck.id);
        if (!existing || deck.updatedAt >= existing.updatedAt) {
          await db.trainingDecks.put(deck);
        }
      }

      for (const pref of d.algPreferences) {
        const existing = await db.algPreferences.get(pref.directionalId);
        if (!existing || pref.updatedAt >= existing.updatedAt) {
          await db.algPreferences.put(pref);
        }
      }

      for (const cc of d.customCases) {
        const existing = await db.customCases.get(cc.id);
        if (!existing || cc.updatedAt >= existing.updatedAt) {
          await db.customCases.put(cc);
        }
      }

      for (const card of d.srsCards) {
        const existing = await db.srsCards.get(card.directionalId);
        if (!existing || card.updatedAt >= existing.updatedAt) {
          await db.srsCards.put(card);
        }
      }

      const existingLogs = await db.reviewLogs.toArray();
      const logKeys = new Set(existingLogs.map((l) => `${l.directionalId}@${l.timestamp}`));
      const newLogs = d.reviewLogs
        .filter((l) => !logKeys.has(`${l.directionalId}@${l.timestamp}`))
        .map((l) => ({
          directionalId: l.directionalId,
          timestamp: l.timestamp,
          rating: l.rating,
          recogMs: l.recogMs,
          execMs: l.execMs,
          source: l.source,
        }));
      if (newLogs.length > 0) {
        await db.reviewLogs.bulkAdd(newLogs);
      }
    },
  );

  return {
    sessions: d.sessions.length,
    solves: d.solves.length,
    algPreferences: d.algPreferences.length,
    customCases: d.customCases.length,
    srsCards: d.srsCards.length,
    reviewLogs: d.reviewLogs.length,
    devices: d.devices.length,
    trainingDecks: trainingDecks.length,
  };
}
