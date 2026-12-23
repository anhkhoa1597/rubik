import { type Quaternion } from './Cube3D';

export interface EulerAnglesDeg {
  /** WCA x-axis pitch (+ = x: Front Green tilts UP toward White Top; - = x') */
  x: number;
  /** WCA y-axis yaw (+ = y: Front Green rotates LEFT like U; - = y') */
  y: number;
  /** WCA z-axis roll (+ = z: Top White tilts RIGHT like F; - = z') */
  z: number;
}

export type WholeCubeRotation = 'x' | "x'" | 'y' | "y'" | 'z' | "z'";
export type WideOrSliceMove =
  | 'r'
  | "r'"
  | 'l'
  | "l'"
  | 'u'
  | "u'"
  | 'd'
  | "d'"
  | 'f'
  | "f'"
  | 'b'
  | "b'"
  | 'M'
  | "M'"
  | 'E'
  | "E'"
  | 'S'
  | "S'";

export interface DiagnosticMoveEntry {
  id: number;
  rawMove: string;
  timestampMs: number;
  deltaMs: number | null;
  inferredCompound: WideOrSliceMove | null;
}

function normalizeQuat(q: Quaternion): Quaternion {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-8) return [0, 0, 0, 1];
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

function relativeQuat(from: Quaternion, to: Quaternion): Quaternion {
  const [ax, ay, az, aw] = normalizeQuat(from);
  const ix = -ax;
  const iy = -ay;
  const iz = -az;
  const iw = aw;
  const [bx, by, bz, bw] = normalizeQuat(to);
  return normalizeQuat([
    iw * bx + ix * bw + iy * bz - iz * by,
    iw * by - ix * bz + iy * bw + iz * bx,
    iw * bz + ix * by - iy * bx + iz * bw,
    iw * bw - ix * bx - iy * by - iz * bz,
  ]);
}

/**
 * Converts a normalized Screen/WCA quaternion [qx, qy, qz, qw] into gimbal-lock-free
 * WCA rotation-vector angles (deg) along the 3 orthogonal axes:
 * - x (+): WCA x rotation (Front Green -> Up White, qx > 0)
 * - y (+): WCA y rotation (Front Green -> Left Orange, qy < 0 in Screen frame)
 * - z (+): WCA z rotation (Up White -> Right Red, qz > 0)
 *
 * Uses exact axis-angle decomposition (2 * atan2(|v|, w) * v / |v|) instead of
 * Tait-Bryan Euler angles so rotating `y` to ±90° never hits gimbal lock or corrupts x/z!
 */
export function quaternionToEulerDeg(q: Quaternion | null): EulerAnglesDeg {
  if (!q) return { x: 0, y: 0, z: 0 };
  let [x, y, z, w] = normalizeQuat(q);

  // Canonical shortest-arc hemisphere (w >= 0 -> angle in [0°, 180°])
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }

  const sinHalf = Math.hypot(x, y, z);
  if (sinHalf < 1e-6) return { x: 0, y: 0, z: 0 };

  const angleDeg = (2 * Math.atan2(sinHalf, w) * 180) / Math.PI;
  const scale = angleDeg / sinHalf;
  const toCleanDeg = (deg: number) => {
    const r = Math.round(deg);
    return Object.is(r, -0) ? 0 : r;
  };

  return {
    x: toCleanDeg(x * scale),
    y: toCleanDeg(-y * scale),
    z: toCleanDeg(z * scale),
  };
}

function shortestAngleDiffDeg(current: number, baseline: number): number {
  let diff = (current - baseline) % 360;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

/**
 * Detects whole-cube WCA rotations (x/x', y/y', z/z') when the quaternion rotates
 * past `thresholdDeg` (default 55°) relative to a baseline pose.
 */
export function detectGyroAxisRotation(
  current: EulerAnglesDeg,
  baseline: EulerAnglesDeg,
  thresholdDeg = 60,
): WholeCubeRotation | null {
  const dx = shortestAngleDiffDeg(current.x, baseline.x);
  const dy = shortestAngleDiffDeg(current.y, baseline.y);
  const dz = shortestAngleDiffDeg(current.z, baseline.z);

  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  const absZ = Math.abs(dz);
  const maxAbs = Math.max(absX, absY, absZ);
  if (maxAbs < thresholdDeg) return null;

  if (maxAbs === absX) return dx > 0 ? 'x' : "x'";
  if (maxAbs === absY) return dy > 0 ? 'y' : "y'";
  return dz > 0 ? 'z' : "z'";
}

interface GyroWideSpec {
  rawFaceMove: string;
  axis: 'x' | 'y' | 'z';
  sign: 1 | -1;
  wide: WideOrSliceMove;
}

/**
 * On physical smart cubes (GAN i4), turning a 2-layer wide move (e.g. `r` = right 2 layers)
 * holds the opposite single face (`L`) stationary while rotating the core + right layer (`x`).
 * Therefore the hardware emits `MOVE: L` + simultaneous core gyro rotation `x` (`r = L + x`)!
 */
const GYRO_WIDE_MAP: readonly GyroWideSpec[] = [
  { rawFaceMove: 'L', axis: 'x', sign: 1, wide: 'r' },
  { rawFaceMove: "L'", axis: 'x', sign: -1, wide: "r'" },
  { rawFaceMove: 'R', axis: 'x', sign: -1, wide: 'l' },
  { rawFaceMove: "R'", axis: 'x', sign: 1, wide: "l'" },
  { rawFaceMove: 'D', axis: 'y', sign: 1, wide: 'u' },
  { rawFaceMove: "D'", axis: 'y', sign: -1, wide: "u'" },
  { rawFaceMove: 'U', axis: 'y', sign: -1, wide: 'd' },
  { rawFaceMove: "U'", axis: 'y', sign: 1, wide: "d'" },
  { rawFaceMove: 'B', axis: 'z', sign: 1, wide: 'f' },
  { rawFaceMove: "B'", axis: 'z', sign: -1, wide: "f'" },
  { rawFaceMove: 'F', axis: 'z', sign: -1, wide: 'b' },
  { rawFaceMove: "F'", axis: 'z', sign: 1, wide: "b'" },
];

/**
 * Infers a true physical wide turn (`r/r'/l/l'/u/u'/d/d'/f/f'/b/b'`) when a single outer-face
 * move coincides with a core gyro rotation along the matching axis (e.g. `L` + `x` -> `r`).
 */
export function detectWideMoveWithGyro(
  rawFaceMove: string,
  quatBefore: Quaternion | null,
  quatAfter: Quaternion | null,
  thresholdDeg = 38,
): WideOrSliceMove | null {
  if (!quatBefore || !quatAfter) return null;
  const deltaEuler = quaternionToEulerDeg(relativeQuat(quatBefore, quatAfter));

  for (const spec of GYRO_WIDE_MAP) {
    if (spec.rawFaceMove !== rawFaceMove) continue;
    const axisVal = deltaEuler[spec.axis];
    const otherMax = Math.max(
      spec.axis === 'x' ? 0 : Math.abs(deltaEuler.x),
      spec.axis === 'y' ? 0 : Math.abs(deltaEuler.y),
      spec.axis === 'z' ? 0 : Math.abs(deltaEuler.z),
    );
    if (axisVal * spec.sign >= thresholdDeg && Math.abs(axisVal) >= otherMax) {
      return spec.wide;
    }
  }
  return null;
}

interface OppositePairSpec {
  first: string;
  second: string;
  slice: WideOrSliceMove;
  wideA: WideOrSliceMove;
  wideB: WideOrSliceMove;
}

// Rapid opposite-face turn pairs within ~340ms classify true slice moves (M/E/S).
// Verified against WCA definitions in state.ts:
//   M = L' R x',  M' = L R' x
//   E = D' U y',  E' = D U' y
//   S = F' B z,   S' = F B' z'
const OPPOSITE_COMPOUND_MAP: readonly OppositePairSpec[] = [
  // X-axis (L & R): M follows L (L' + R), M' follows R (L + R')
  { first: "L'", second: 'R', slice: 'M', wideA: "r'", wideB: 'l' },
  { first: 'R', second: "L'", slice: 'M', wideA: "r'", wideB: 'l' },
  { first: 'L', second: "R'", slice: "M'", wideA: 'r', wideB: "l'" },
  { first: "R'", second: 'L', slice: "M'", wideA: 'r', wideB: "l'" },
  // Y-axis (D & U): E follows D (D' + U), E' follows U (D + U')
  { first: "D'", second: 'U', slice: 'E', wideA: "u'", wideB: 'd' },
  { first: 'U', second: "D'", slice: 'E', wideA: "u'", wideB: 'd' },
  { first: 'D', second: "U'", slice: "E'", wideA: 'u', wideB: "d'" },
  { first: "U'", second: 'D', slice: "E'", wideA: 'u', wideB: "d'" },
  // Z-axis (F & B): S follows F (F' + B), S' follows B (F + B')
  { first: "F'", second: 'B', slice: 'S', wideA: 'f', wideB: "b'" },
  { first: 'B', second: "F'", slice: 'S', wideA: 'f', wideB: "b'" },
  { first: 'F', second: "B'", slice: "S'", wideA: "f'", wideB: 'b' },
  { first: "B'", second: 'F', slice: "S'", wideA: "f'", wideB: 'b' },
];

export interface CompoundDetectionResult {
  slice: WideOrSliceMove;
  wideMoves: [WideOrSliceMove, WideOrSliceMove];
}

/**
 * Classifies two rapid consecutive quarter turns on opposite faces (within `windowMs`)
 * into their exact WCA slice (`M/M'/E/E'/S/S'`) notation.
 */
export function detectWideOrSlicePair(
  prevMove: string,
  currMove: string,
  deltaMs: number,
  windowMs = 340,
): CompoundDetectionResult | null {
  if (deltaMs < 0 || deltaMs > windowMs) return null;
  for (const spec of OPPOSITE_COMPOUND_MAP) {
    if (spec.first === prevMove && spec.second === currMove) {
      return {
        slice: spec.slice,
        wideMoves: [spec.wideA, spec.wideB],
      };
    }
  }
  return null;
}
