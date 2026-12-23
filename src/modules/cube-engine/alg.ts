import { type BaseMove, type FaceChar, parseSingleMoveToken } from './state';

export interface MoveToken {
  base: BaseMove;
  amount: 1 | 2 | 3;
}

const ROTATION_SET = new Set<BaseMove>(['x', 'y', 'z']);
const SLICE_SET = new Set<BaseMove>(['M', 'E', 'S']);

export function parseAlg(input: string): MoveToken[] {
  const cleaned = input.replace(/[()[\],]/g, ' ').trim();
  if (!cleaned) return [];
  const tokens: MoveToken[] = [];
  for (const part of cleaned.split(/\s+/)) {
    if (!part) continue;
    const parsed = parseSingleMoveToken(part);
    if (!parsed) {
      throw new Error(`Invalid move token "${part}" in alg "${input}"`);
    }
    tokens.push(parsed);
  }
  return tokens;
}

const WIDE_TO_WCA: Partial<Record<BaseMove, string>> = {
  u: 'Uw',
  r: 'Rw',
  f: 'Fw',
  d: 'Dw',
  l: 'Lw',
  b: 'Bw',
};

export function formatMove(token: MoveToken): string {
  if (token.amount === 2) return `${token.base}2`;
  if (token.amount === 3) return `${token.base}'`;
  return token.base;
}

export function formatMoveDisplay(token: MoveToken, wcaWide = false): string {
  const baseStr = wcaWide ? (WIDE_TO_WCA[token.base] ?? token.base) : token.base;
  if (token.amount === 2) return `${baseStr}2`;
  if (token.amount === 3) return `${baseStr}'`;
  return baseStr;
}

export function formatAlg(tokens: readonly MoveToken[], wcaWide = false): string {
  return tokens.map((t) => formatMoveDisplay(t, wcaWide)).join(' ');
}

export function formatAlgString(alg: string, wcaWide = false): string {
  if (!wcaWide) return alg;
  try {
    return formatAlg(parseAlg(alg), true);
  } catch {
    return alg;
  }
}

export function invertAlg(input: string | readonly MoveToken[]): MoveToken[] {
  const tokens = typeof input === 'string' ? parseAlg(input) : input;
  return [...tokens].reverse().map((t) => ({
    base: t.base,
    amount: (t.amount === 2 ? 2 : t.amount === 1 ? 3 : 1) as 1 | 2 | 3,
  }));
}

export function simplifyAlg(tokens: readonly MoveToken[]): MoveToken[] {
  const stack: MoveToken[] = [];
  for (const token of tokens) {
    const prev = stack[stack.length - 1];
    if (prev && prev.base === token.base) {
      const combined = (prev.amount + token.amount) % 4;
      if (combined === 0) {
        stack.pop();
      } else {
        stack[stack.length - 1] = { base: prev.base, amount: combined as 1 | 2 | 3 };
      }
    } else {
      stack.push({ ...token });
    }
  }
  return stack;
}

export function stripAuf(tokens: readonly MoveToken[]): MoveToken[] {
  let start = 0;
  let end = tokens.length;
  while (start < end && tokens[start]?.base === 'U') start++;
  while (end > start && tokens[end - 1]?.base === 'U') end--;
  return tokens.slice(start, end);
}

export function countStm(input: string | readonly MoveToken[]): number {
  const tokens = typeof input === 'string' ? parseAlg(input) : input;
  let count = 0;
  for (const t of tokens) {
    if (!ROTATION_SET.has(t.base)) count += 1;
  }
  return count;
}

export function countQtm(input: string | readonly MoveToken[]): number {
  const tokens = typeof input === 'string' ? parseAlg(input) : input;
  let count = 0;
  for (const t of tokens) {
    if (ROTATION_SET.has(t.base)) continue;
    const quarterUnits = t.amount === 2 ? 2 : 1;
    count += SLICE_SET.has(t.base) ? quarterUnits * 2 : quarterUnits;
  }
  return count;
}

const KNOWN_TRIGGERS: readonly (readonly string[])[] = [
  ['R', 'U', "R'", "U'"],
  ['R', "U'", "R'", 'U'],
  ["R'", 'F', 'R', "F'"],
  ['F', "R'", "F'", 'R'],
  ["L'", "U'", 'L', 'U'],
  ['L', 'U', "L'", "U'"],
  ['L', "F'", "L'", 'F'],
  ['R', 'U2', "R'", "U'"],
  ["R'", 'U2', 'R', 'U'],
  ['R', 'U', "R'"],
  ['R', "U'", "R'"],
  ["R'", "U'", 'R'],
  ["R'", 'U', 'R'],
  ['R', 'U2', "R'"],
  ["R'", 'U2', 'R'],
  ["L'", "U'", 'L'],
  ["L'", 'U', 'L'],
  ['L', 'U', "L'"],
  ['L', "U'", "L'"],
  ["L'", 'U2', 'L'],
  ['L', 'U2', "L'"],
  ['r', 'U', "R'", "U'"],
  ["r'", 'F', 'R', "F'"],
];

export function chunkTriggers(input: string | readonly MoveToken[]): string {
  const tokens = typeof input === 'string' ? parseAlg(input) : input;
  const formatted = tokens.map(formatMove);
  const chunks: string[] = [];

  let i = 0;
  while (i < formatted.length) {
    let matchedLen = 0;
    for (const trig of KNOWN_TRIGGERS) {
      if (i + trig.length > formatted.length) continue;
      let match = true;
      for (let j = 0; j < trig.length; j++) {
        if (formatted[i + j] !== trig[j]) {
          match = false;
          break;
        }
      }
      if (match) {
        matchedLen = trig.length;
        break;
      }
    }
    if (matchedLen > 0) {
      chunks.push(`(${formatted.slice(i, i + matchedLen).join(' ')})`);
      i += matchedLen;
    } else {
      chunks.push(formatted[i]!);
      i += 1;
    }
  }

  return chunks.join(' ');
}

export interface CollapsedMoveSpan {
  move: string;
  token: MoveToken;
  /** Inclusive start index in the original raw move array. */
  startIdx: number;
  /** Exclusive end index in the original raw move array. */
  endIdx: number;
}

const OUTER_FACE_AXIS: Partial<Record<BaseMove, 0 | 1 | 2>> = {
  R: 0,
  L: 0,
  U: 1,
  D: 1,
  F: 2,
  B: 2,
};

function rotatePhysToVirtMap(
  map: Record<FaceChar, FaceChar>,
  rot: 'x' | "x'" | 'x2' | 'y' | "y'" | 'y2' | 'z' | "z'" | 'z2',
): Record<FaceChar, FaceChar> {
  const stepOnce = (
    v: FaceChar,
    axis: 'x' | 'y' | 'z',
    cw: boolean,
  ): FaceChar => {
    if (axis === 'x') {
      // x (cw): F->U->B->D->F ; x' (ccw): U->F->D->B->U
      const table: Record<FaceChar, FaceChar> = cw
        ? { F: 'U', U: 'B', B: 'D', D: 'F', R: 'R', L: 'L' }
        : { U: 'F', F: 'D', D: 'B', B: 'U', R: 'R', L: 'L' };
      return table[v];
    }
    if (axis === 'y') {
      // y (cw): R->F->L->B->R ; y' (ccw): F->R->B->L->F
      const table: Record<FaceChar, FaceChar> = cw
        ? { R: 'F', F: 'L', L: 'B', B: 'R', U: 'U', D: 'D' }
        : { F: 'R', R: 'B', B: 'L', L: 'F', U: 'U', D: 'D' };
      return table[v];
    }
    // z (cw): L->U->R->D->L ; z' (ccw): U->L->D->R->U
    const table: Record<FaceChar, FaceChar> = cw
      ? { L: 'U', U: 'R', R: 'D', D: 'L', F: 'F', B: 'B' }
      : { U: 'L', L: 'D', D: 'R', R: 'U', F: 'F', B: 'B' };
    return table[v];
  };

  const axis = rot[0] as 'x' | 'y' | 'z';
  const count = rot.endsWith('2') ? 2 : 1;
  const cw = !rot.endsWith("'");
  const next = { ...map };
  for (const phys of ['U', 'R', 'F', 'D', 'L', 'B'] as const) {
    let v = map[phys];
    for (let k = 0; k < count; k++) {
      v = stepOnce(v, axis, cw);
    }
    next[phys] = v;
  }
  return next;
}

export interface SliceGyroFrame {
  tMs: number;
  q: readonly [number, number, number, number];
}

function quatAngleDeg(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): number {
  const lenA = Math.hypot(a[0], a[1], a[2], a[3]);
  const lenB = Math.hypot(b[0], b[1], b[2], b[3]);
  if (lenA < 1e-8 || lenB < 1e-8) return 0;
  const dot = Math.abs(
    (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]) / (lenA * lenB),
  );
  return (2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI;
}

/**
 * Checks whether recorded GAN i4 IMU gyro frames show a genuine physical core rotation
 * during an opposite-face move run (`L/R` -> M, `U/D` -> E, `F/B` -> S).
 * - Real M/E/S turns spin the GAN i4 core ~90° (or ~180° for M2/E2/S2).
 * - Two independent outer-face turns (e.g. Cross `L` + `R'` 80ms apart) leave the core steady (~0-18°).
 * Returns `null` when gyro data does not cover this move window (falls back to tight timing).
 */
function checkGyroSliceCoreRotation(
  gyroFrames: readonly SliceGyroFrame[] | undefined,
  tStartRelMs: number,
  tEndRelMs: number,
  isDouble: boolean,
): boolean | null {
  if (!gyroFrames || gyroFrames.length < 2) return null;

  const firstFrameT = gyroFrames[0]!.tMs;
  const lastFrameT = gyroFrames[gyroFrames.length - 1]!.tMs;
  if (lastFrameT < tStartRelMs - 150 || firstFrameT > tEndRelMs + 250) {
    return null;
  }

  const beforeTarget = Math.max(0, tStartRelMs - 80);
  let beforeIdx = 0;
  for (let idx = 0; idx < gyroFrames.length; idx++) {
    if (gyroFrames[idx]!.tMs <= beforeTarget) {
      beforeIdx = idx;
    } else {
      break;
    }
  }
  const qBefore = gyroFrames[beforeIdx]!.q;

  const afterWindowEnd = tEndRelMs + 150;
  let maxAngleDeg = 0;
  let sampledAfter = false;
  let includedFirstAfterEnd = false;

  for (let idx = beforeIdx + 1; idx < gyroFrames.length; idx++) {
    const f = gyroFrames[idx]!;
    if (f.tMs < tStartRelMs) continue;
    if (f.tMs <= afterWindowEnd) {
      sampledAfter = true;
      const deg = quatAngleDeg(qBefore, f.q);
      if (deg > maxAngleDeg) maxAngleDeg = deg;
      if (f.tMs >= tEndRelMs) includedFirstAfterEnd = true;
    } else {
      if (!includedFirstAfterEnd) {
        sampledAfter = true;
        const deg = quatAngleDeg(qBefore, f.q);
        if (deg > maxAngleDeg) maxAngleDeg = deg;
      }
      break;
    }
  }

  if (!sampledAfter) return null;
  return maxAngleDeg >= (isDouble ? 52 : 40);
}

/**
 * Collapses raw physical quarter-turn streams from a smart cube (GAN i4) into clean
 * speedcuber WCA notation with exact replay index spans:
 * - Merges consecutive same-face turns (`R R` -> `R2`, `U' U' U'` -> `U`, `U U U'` -> `U`).
 * - Recognizes true opposite-face slice moves (`M/M'/M2`, `E/E'/E2`, `S/S'/S2`) verified by
 *   recorded core gyro rotation when available, or ultra-tight simultaneous hardware timing
 *   (`<= 45ms`) when gyro is unavailable — preventing rapid two-hand Cross moves (e.g. 80ms apart)
 *   from ever being misclassified as `M'` / `E` / `S`!
 */
export function collapsePhysicalMoves(
  rawMoves: readonly string[],
  options?: {
    timestampsMs?: readonly number[];
    sliceMaxGapMs?: number;
    collapseSlices?: boolean;
    gyroFrames?: readonly SliceGyroFrame[];
    solveStartTimestampMs?: number;
  },
): CollapsedMoveSpan[] {
  const collapseSlices = options?.collapseSlices ?? true;
  const sliceMaxGapMs = options?.sliceMaxGapMs ?? 45;
  const timestamps = options?.timestampsMs;
  const gyroFrames = options?.gyroFrames;
  const solveStartTs = options?.solveStartTimestampMs ?? timestamps?.[0] ?? 0;

  const parsed: (MoveToken | null)[] = rawMoves.map((m) => parseSingleMoveToken(m));
  let physToVirt: Record<FaceChar, FaceChar> = {
    U: 'U',
    R: 'R',
    F: 'F',
    D: 'D',
    L: 'L',
    B: 'B',
  };

  const out: CollapsedMoveSpan[] = [];
  let i = 0;

  while (i < parsed.length) {
    const first = parsed[i];
    if (!first) {
      i += 1;
      continue;
    }

    const firstVirtBase =
      first.base in physToVirt ? physToVirt[first.base as FaceChar] : first.base;
    const axis = OUTER_FACE_AXIS[firstVirtBase];

    // Non-outer moves (already slice/wide/rotation) pass through cleanly
    if (axis === undefined) {
      out.push({
        move: formatMove(first),
        token: first,
        startIdx: i,
        endIdx: i + 1,
      });
      i += 1;
      continue;
    }

    // Scan maximal consecutive run on this same axis (e.g. R/L, U/D, F/B)
    let j = i;
    while (j < parsed.length) {
      const tok = parsed[j];
      if (!tok) break;
      const vb = tok.base in physToVirt ? physToVirt[tok.base as FaceChar] : tok.base;
      if (OUTER_FACE_AXIS[vb] !== axis) break;
      j += 1;
    }

    // Collect virtual tokens inside [i..j)
    const runFaces: FaceChar[] = [];
    const runTokens: { face: FaceChar; amount: 1 | 2 | 3; rawIdx: number }[] = [];
    for (let k = i; k < j; k++) {
      const tok = parsed[k]!;
      const vf = physToVirt[tok.base as FaceChar];
      runFaces.push(vf);
      runTokens.push({ face: vf, amount: tok.amount, rawIdx: k });
    }

    const facePair: [FaceChar, FaceChar] =
      axis === 0 ? ['L', 'R'] : axis === 1 ? ['D', 'U'] : ['F', 'B'];
    const [faceA] = facePair;

    let netA = 0;
    let netB = 0;
    let sawA = false;
    let sawB = false;
    let switches = 0;
    for (let k = 0; k < runTokens.length; k++) {
      const item = runTokens[k]!;
      if (item.face === faceA) {
        netA = (netA + item.amount) % 4;
        sawA = true;
      } else {
        netB = (netB + item.amount) % 4;
        sawB = true;
      }
      if (k > 0 && runTokens[k - 1]!.face !== item.face) {
        switches += 1;
      }
    }

    // Check if the opposite-face run qualifies as a true slice move (M/E/S)
    const isSliceShape =
      sawA &&
      sawB &&
      ((netA === 3 && netB === 1) ||
        (netA === 1 && netB === 3) ||
        (netA === 2 && netB === 2));

    let sliceVerified = false;
    if (collapseSlices && isSliceShape) {
      const isDoubleSlice = netA === 2 && netB === 2;
      const maxGap = timestamps
        ? (() => {
            let m = 0;
            for (let k = i + 1; k < j; k++) {
              const dt = Math.max(0, (timestamps[k] ?? 0) - (timestamps[k - 1] ?? 0));
              if (dt > m) m = dt;
            }
            return m;
          })()
        : 0;

      const gyroConfirmed =
        timestamps && gyroFrames && gyroFrames.length >= 2
          ? checkGyroSliceCoreRotation(
              gyroFrames,
              Math.max(0, (timestamps[i] ?? solveStartTs) - solveStartTs),
              Math.max(0, (timestamps[j - 1] ?? solveStartTs) - solveStartTs),
              isDoubleSlice,
            )
          : null;

      if (gyroConfirmed === false) {
        // Recorded gyro explicitly proves the core did NOT spin -> two independent outer turns!
        sliceVerified = false;
      } else if (gyroConfirmed === true) {
        // Core rotated ~90°/180° -> confirm slice as long as moves belong to the same gesture burst
        sliceVerified = !timestamps || maxGap <= Math.max(sliceMaxGapMs, 180);
      } else if (!timestamps) {
        // Pure move-string reconstruction without timestamps (e.g. alg tests / H-perm strings)
        sliceVerified = true;
      } else if (switches >= 2) {
        // Interleaved opposite-face burst (e.g. L' R R L' for M2) without gyro: require tight burst
        sliceVerified = maxGap <= Math.max(sliceMaxGapMs * 3, 140);
      } else {
        // Non-interleaved pair (e.g. L R' or R2 L2) without gyro: require simultaneous hardware ticks (<= 45ms)
        sliceVerified = maxGap <= sliceMaxGapMs;
      }
    }

    const canCollapseSlice = sliceVerified;

    if (canCollapseSlice) {
      const sliceBase: 'M' | 'E' | 'S' = axis === 0 ? 'M' : axis === 1 ? 'E' : 'S';
      const sliceAmount: 1 | 2 | 3 =
        netA === 2 ? 2 : netA === 3 ? 1 : 3; // L' R = M (1), L R' = M' (3), L2 R2 = M2 (2)
      const sliceToken: MoveToken = { base: sliceBase, amount: sliceAmount };
      out.push({
        move: formatMove(sliceToken),
        token: sliceToken,
        startIdx: i,
        endIdx: j,
      });

      // Update virtual center orientation after slice move:
      // M -> x', M' -> x, M2 -> x2; E -> y', E' -> y, E2 -> y2; S -> z, S' -> z', S2 -> z2
      if (sliceBase === 'M') {
        physToVirt = rotatePhysToVirtMap(
          physToVirt,
          sliceAmount === 2 ? 'x2' : sliceAmount === 1 ? "x'" : 'x',
        );
      } else if (sliceBase === 'E') {
        physToVirt = rotatePhysToVirtMap(
          physToVirt,
          sliceAmount === 2 ? 'y2' : sliceAmount === 1 ? "y'" : 'y',
        );
      } else {
        physToVirt = rotatePhysToVirtMap(
          physToVirt,
          sliceAmount === 2 ? 'z2' : sliceAmount === 1 ? 'z' : "z'",
        );
      }
      i = j;
      continue;
    }

    // Otherwise collapse consecutive runs of identical faces within [i..j) cleanly!
    let k = 0;
    while (k < runTokens.length) {
      const f = runTokens[k]!.face;
      let sum = 0;
      const spanStart = runTokens[k]!.rawIdx;
      let spanEnd = spanStart + 1;
      while (k < runTokens.length && runTokens[k]!.face === f) {
        sum = (sum + runTokens[k]!.amount) % 4;
        spanEnd = runTokens[k]!.rawIdx + 1;
        k += 1;
      }
      if (sum !== 0) {
        const mergedTok: MoveToken = { base: f, amount: sum as 1 | 2 | 3 };
        out.push({
          move: formatMove(mergedTok),
          token: mergedTok,
          startIdx: spanStart,
          endIdx: spanEnd,
        });
      }
    }

    i = j;
  }

  return out;
}
