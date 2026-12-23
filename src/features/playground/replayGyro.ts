import {
  collapsePhysicalMoves,
  type FaceChar,
  type Quaternion,
} from '../../modules/cube-engine';
import {
  SCREEN_Z2_QUAT,
  multiplyQuaternions,
  normalizeQuaternion,
} from '../../modules/gan-ble';
import type {
  PhaseBreakdownRecord,
  TimedGyroFrame,
  TimedMove,
} from '../../modules/storage-backup';

const IDENTITY_QUAT: Quaternion = [0, 0, 0, 1];

// 4 adjacent edge pairs on each face center (centerIdx, [edgeOnFace, adjacentSticker, adjacentCenter])
const CROSS_FACE_SPECS: readonly {
  face: FaceChar;
  centerIdx: number;
  edges: readonly [number, number, number][];
}[] = [
  {
    face: 'U',
    centerIdx: 4,
    edges: [
      [1, 46, 49],
      [5, 10, 13],
      [7, 19, 22],
      [3, 37, 40],
    ],
  },
  {
    face: 'D',
    centerIdx: 31,
    edges: [
      [28, 25, 22],
      [32, 16, 13],
      [34, 52, 49],
      [30, 43, 40],
    ],
  },
  {
    face: 'F',
    centerIdx: 22,
    edges: [
      [19, 7, 4],
      [23, 12, 13],
      [25, 28, 31],
      [21, 41, 40],
    ],
  },
  {
    face: 'B',
    centerIdx: 49,
    edges: [
      [46, 1, 4],
      [50, 39, 40],
      [52, 34, 31],
      [48, 14, 13],
    ],
  },
  {
    face: 'R',
    centerIdx: 13,
    edges: [
      [10, 5, 4],
      [14, 48, 49],
      [16, 32, 31],
      [12, 23, 22],
    ],
  },
  {
    face: 'L',
    centerIdx: 40,
    edges: [
      [37, 3, 4],
      [41, 21, 22],
      [43, 30, 31],
      [39, 50, 49],
    ],
  },
];

function axisAngleScreenQuat(axis: 'x' | 'y' | 'z', deg: number): Quaternion {
  const halfRad = ((deg * Math.PI) / 180) * 0.5;
  const s = Math.sin(halfRad);
  const c = Math.cos(halfRad);
  if (axis === 'x') return [s, 0, 0, c];
  // Screen +Y is Down, so positive WCA y-yaw (Front -> Left) rotates around -Y
  if (axis === 'y') return [0, -s, 0, c];
  return [0, 0, s, c];
}

function composeWcaPose(base: Quaternion, pitchXDeg: number, yawYDeg: number, rollZDeg: number): Quaternion {
  let q = base;
  if (Math.abs(yawYDeg) > 0.01) {
    q = multiplyQuaternions(axisAngleScreenQuat('y', yawYDeg), q);
  }
  if (Math.abs(pitchXDeg) > 0.01) {
    q = multiplyQuaternions(axisAngleScreenQuat('x', pitchXDeg), q);
  }
  if (Math.abs(rollZDeg) > 0.01) {
    q = multiplyQuaternions(axisAngleScreenQuat('z', rollZDeg), q);
  }
  return normalizeQuaternion(q);
}

/**
 * Shortest-arc Spherical Linear Interpolation (SLERP) between two unit quaternions.
 */
export function slerpReplayQuaternion(a: Quaternion, b: Quaternion, t: number): Quaternion {
  const clampedT = Math.max(0, Math.min(1, t));
  const [ax, ay, az, aw] = normalizeQuaternion(a);
  let [bx, by, bz, bw] = normalizeQuaternion(b);
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (dot > 0.9995) {
    return normalizeQuaternion([
      ax + clampedT * (bx - ax),
      ay + clampedT * (by - ay),
      az + clampedT * (bz - az),
      aw + clampedT * (bw - aw),
    ]);
  }
  const theta0 = Math.acos(Math.min(1, Math.max(-1, dot)));
  const sin0 = Math.sin(theta0);
  const wA = Math.sin((1 - clampedT) * theta0) / sin0;
  const wB = Math.sin(clampedT * theta0) / sin0;
  return normalizeQuaternion([
    wA * ax + wB * bx,
    wA * ay + wB * by,
    wA * az + wB * bz,
    wA * aw + wB * bw,
  ]);
}

/**
 * Samples a recorded or synthesized TimedGyroFrame stream at `tMs` using exact SLERP.
 */
export function sampleGyroQuaternionAtMs(
  frames: readonly TimedGyroFrame[],
  tMs: number,
): Quaternion | null {
  if (frames.length === 0) return null;
  if (frames.length === 1 || tMs <= frames[0]!.tMs) {
    return normalizeQuaternion(frames[0]!.q);
  }
  const last = frames[frames.length - 1]!;
  if (tMs >= last.tMs) {
    return normalizeQuaternion(last.q);
  }

  // Binary search for largest index lo such that frames[lo].tMs <= tMs
  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid]!.tMs <= tMs) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = frames[lo]!;
  const b = frames[hi]!;
  const span = Math.max(1, b.tMs - a.tMs);
  const alpha = (tMs - a.tMs) / span;
  return slerpReplayQuaternion(a.q, b.q, alpha);
}

/**
 * Detects which physical face (U=White, D=Yellow, F=Green, B=Blue, R=Red, L=Orange)
 * had its Cross solved at the end of the Cross stage.
 */
export function detectSolvedCrossFace(
  states: readonly string[],
  phases: readonly PhaseBreakdownRecord[],
): FaceChar {
  const crossPhase = phases.find((p) => p.phase === 'Cross');
  const checkIdx = crossPhase
    ? Math.min(states.length - 1, Math.max(0, crossPhase.endMoveIdx))
    : Math.min(states.length - 1, Math.floor(states.length * 0.25));
  const state = states[checkIdx];
  if (!state || state.length < 54) return 'U';

  // Prefer White (U) then Yellow (D), matching standard CFOP orientation priority
  let bestFace: FaceChar = 'U';
  let bestScore = -1;
  for (const spec of CROSS_FACE_SPECS) {
    const center = state[spec.centerIdx];
    let score = 0;
    for (const [edgeIdx, adjIdx, adjCenterIdx] of spec.edges) {
      if (state[edgeIdx] === center && state[adjIdx] === state[adjCenterIdx]) {
        score += 1;
      }
    }
    if (score === 4) return spec.face;
    if (score > bestScore) {
      bestScore = score;
      bestFace = spec.face;
    }
  }
  return bestFace;
}

/**
 * Base screen-frame quaternion that places the solved Cross face on the bottom (`D` hold)
 * just like a speedcuber physically holds the cube during CFOP.
 */
export function getCrossBottomBaseQuaternion(crossFace: FaceChar): Quaternion {
  switch (crossFace) {
    case 'U':
      return SCREEN_Z2_QUAT; // White Cross on bottom -> Yellow on top, Green in front
    case 'D':
      return IDENTITY_QUAT; // Yellow Cross on bottom -> White on top, Green in front
    case 'F':
      return axisAngleScreenQuat('x', -90);
    case 'B':
      return axisAngleScreenQuat('x', 90);
    case 'R':
      return axisAngleScreenQuat('z', 90);
    case 'L':
      return axisAngleScreenQuat('z', -90);
  }
}

function getSlotTargetYawDeg(direction?: string): number {
  switch (direction) {
    case 'FR':
      return 6;
    case 'FL':
      return -28;
    case 'BR':
      return 42;
    case 'BL':
      return -48;
    default:
      return 0;
  }
}

function toTuple(q: Quaternion): [number, number, number, number] {
  return [
    Math.round(q[0] * 10000) / 10000,
    Math.round(q[1] * 10000) / 10000,
    Math.round(q[2] * 10000) / 10000,
    Math.round(q[3] * 10000) / 10000,
  ];
}

/**
 * Synthesizes a physically grounded CFOP hold-orientation timeline for legacy solves
 * that were saved before real GAN i4 IMU recording was enabled.
 * Always orients Cross-on-bottom (e.g., Yellow-on-top for White Cross) and smoothly
 * tracks F2L slot yaw, slice/wide tilts, and ergonomic OLL/PLL hold angles.
 */
export function buildInferredReplayGyroFrames(params: {
  states: readonly string[];
  moves: readonly TimedMove[];
  phases: readonly PhaseBreakdownRecord[];
  totalTimeMs: number;
}): TimedGyroFrame[] {
  const { states, moves, phases, totalTimeMs } = params;
  if (moves.length === 0) return [];

  const firstTs = moves[0]!.timestampMs;
  const durationMs = Math.max(
    1,
    totalTimeMs,
    moves[moves.length - 1]!.timestampMs - firstTs,
  );
  const crossFace = detectSolvedCrossFace(states, phases);
  const baseQuat = getCrossBottomBaseQuaternion(crossFace);

  const frames: TimedGyroFrame[] = [];
  const push = (tMs: number, q: Quaternion) => {
    const t = Math.max(0, Math.round(tMs));
    const tuple = toTuple(q);
    const prev = frames[frames.length - 1];
    if (prev && t <= prev.tMs) {
      frames[frames.length - 1] = { tMs: prev.tMs, q: tuple };
      return;
    }
    frames.push({ tMs: t, q: tuple });
  };

  // Start pose: natural speedcuber Cross hold (slightly pitched forward to view Front + Top)
  push(0, composeWcaPose(baseQuat, 14, -10, 0));

  if (phases.length === 0) {
    // Fallback without CFOP phase breakdown: gently sway through the solve
    const midMs = Math.round(durationMs * 0.5);
    push(midMs, composeWcaPose(baseQuat, 12, 16, 4));
    push(durationMs, composeWcaPose(baseQuat, 10, -4, 0));
    return frames;
  }

  for (const phase of phases) {
    const startMove = moves[Math.min(moves.length - 1, Math.max(0, phase.startMoveIdx))];
    const endMove = moves[Math.min(moves.length - 1, Math.max(0, phase.endMoveIdx - 1))];
    const startRelMs = startMove ? Math.max(0, startMove.timestampMs - firstTs) : 0;
    const endRelMs = endMove ? Math.max(startRelMs, endMove.timestampMs - firstTs) : startRelMs;
    const midRelMs = Math.round((startRelMs + endRelMs) * 0.5);

    const collapsed = collapsePhysicalMoves(phase.moves, { collapseSlices: true });
    const hasSlice = collapsed.some((c) => ['M', 'S', 'E'].includes(c.token.base));
    const hasLeftHeavy =
      phase.moves.filter((m) => m[0] === 'L').length >
      phase.moves.filter((m) => m[0] === 'R').length;

    if (phase.phase === 'Cross') {
      push(startRelMs, composeWcaPose(baseQuat, 18, -12, -4));
      push(endRelMs, composeWcaPose(baseQuat, 12, 4, 0));
    } else if (phase.phase.startsWith('F2L')) {
      const slotYaw = getSlotTargetYawDeg(phase.direction);
      const handRoll = hasLeftHeavy ? -7 : 7;
      push(startRelMs, composeWcaPose(baseQuat, 14, slotYaw * 0.65, handRoll * 0.5));
      push(midRelMs, composeWcaPose(baseQuat, 16, slotYaw, handRoll));
      push(endRelMs, composeWcaPose(baseQuat, 12, slotYaw * 0.85, handRoll * 0.35));
    } else if (phase.phase === 'OLL') {
      const slicePitch = hasSlice ? 20 : 12;
      push(startRelMs, composeWcaPose(baseQuat, 10, -8, 0));
      push(midRelMs, composeWcaPose(baseQuat, slicePitch, 8, hasSlice ? -6 : 5));
      push(endRelMs, composeWcaPose(baseQuat, 10, 0, 0));
    } else {
      // PLL / ZBLL
      const slicePitch = hasSlice ? 22 : 12;
      push(startRelMs, composeWcaPose(baseQuat, 10, -10, 0));
      push(midRelMs, composeWcaPose(baseQuat, slicePitch, 10, hasSlice ? 8 : -5));
      push(endRelMs, composeWcaPose(baseQuat, 8, 0, 0));
    }
  }

  push(durationMs, composeWcaPose(baseQuat, 8, 0, 0));
  return frames;
}
