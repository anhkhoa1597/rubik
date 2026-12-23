import { type CSSProperties, memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  getLayerTurnSpec,
  inferSingleMove,
  type CubieCoord,
  type LayerTurnSpec,
} from './cubeAnimation';
import { findLiveMovePath, getLiveGyro, subscribeLiveGyro } from './liveGyroBus';
import { applyMove, type FaceChar } from './state';

export type Quaternion = readonly [number, number, number, number];

export interface Cube3DProps {
  facelets: string;
  size?: number;
  /** Optional explicit quaternion override (e.g., mock test override). */
  quaternion?: Quaternion | null;
  /** When true (and `quaternion` is null/undefined), streams live GAN i4 gyro directly at native VSync FPS with zero React re-renders. */
  followLiveGyro?: boolean;
  topFace?: FaceChar;
  /** Straight-on 0° horizontal front camera (Front Green + White top strip after Reset Gyro — no left/right side faces). */
  straightFront?: boolean;
  /** Optional explicit latest move for wide/slice/rotation animation; falls back to auto single-move inference. */
  lastMove?: string | null;
  maskedIndices?: ReadonlySet<number>;
  dimmed?: boolean;
  hoverFloat?: boolean;
  className?: string;
}

interface CubieDescriptor {
  key: string;
  x: CubieCoord;
  y: CubieCoord;
  z: CubieCoord;
  /** Indexed by FACE_DEFS index (0..5) -> sticker facelet index or -1 */
  stickerIdxByFace: readonly [number, number, number, number, number, number];
  stickers: Partial<Record<FaceChar, number>>;
}

interface FaceDef {
  key: FaceChar;
  nx: number;
  ny: number;
  nz: number;
  ux: number;
  uy: number;
  uz: number;
  vx: number;
  vy: number;
  vz: number;
}

interface QueuedTurn {
  id: number;
  spec: LayerTurnSpec;
  postFacelets: string;
  elapsedMs: number;
}

const IDENTITY_QUAT: Quaternion = [0, 0, 0, 1];
const CAMERA_DIST = 9.8;
const VSYNC_IDLE_GRACE_MS = 260;

// Acubemy-calibrated glossy speedcube sticker colors
const STICKER_HEX: Record<string, string> = {
  U: '#F4F3EE', // Clean warm white
  R: '#EB3E3E', // Crisp red
  F: '#22C95E', // Lively green
  D: '#F8DE26', // Bright yellow
  L: '#FF7B1A', // Vibrant orange
  B: '#257FE0', // Rich blue
};

const MASK_HEX = '#35383E';
const PLASTIC_HEX = '#0E1013';

// Pre-bake 64-step directional lighting color LUTs at module load (0 parseInt / 0 string allocations per frame!)
const LIGHT_LUT_STEPS = 64;

function buildShadeLut(hex: string, minFactor: number, maxFactor: number): readonly string[] {
  const num = parseInt(hex.slice(1), 16);
  const baseR = (num >> 16) & 0xff;
  const baseG = (num >> 8) & 0xff;
  const baseB = num & 0xff;
  const lut: string[] = new Array<string>(LIGHT_LUT_STEPS);
  for (let i = 0; i < LIGHT_LUT_STEPS; i++) {
    const t = i / (LIGHT_LUT_STEPS - 1);
    const f = minFactor + (maxFactor - minFactor) * t;
    const r = Math.min(255, Math.max(0, Math.round(baseR * f)));
    const g = Math.min(255, Math.max(0, Math.round(baseG * f)));
    const b = Math.min(255, Math.max(0, Math.round(baseB * f)));
    lut[i] = `rgb(${r},${g},${b})`;
  }
  return lut;
}

const SHADE_LUT: Record<string, readonly string[]> = {
  U: buildShadeLut(STICKER_HEX.U!, 0.89, 1.0),
  R: buildShadeLut(STICKER_HEX.R!, 0.89, 1.0),
  F: buildShadeLut(STICKER_HEX.F!, 0.89, 1.0),
  D: buildShadeLut(STICKER_HEX.D!, 0.89, 1.0),
  L: buildShadeLut(STICKER_HEX.L!, 0.89, 1.0),
  B: buildShadeLut(STICKER_HEX.B!, 0.89, 1.0),
};
const MASK_SHADED_COLOR = buildShadeLut(MASK_HEX, 0.96, 0.96)[0]!;

// 6 local cubie face definitions in (+X right, +Y down, +Z front) screen coordinates
const FACE_DEFS: readonly FaceDef[] = [
  { key: 'F', nx: 0, ny: 0, nz: 1, ux: 1, uy: 0, uz: 0, vx: 0, vy: 1, vz: 0 },
  { key: 'B', nx: 0, ny: 0, nz: -1, ux: -1, uy: 0, uz: 0, vx: 0, vy: 1, vz: 0 },
  { key: 'R', nx: 1, ny: 0, nz: 0, ux: 0, uy: 0, uz: -1, vx: 0, vy: 1, vz: 0 },
  { key: 'L', nx: -1, ny: 0, nz: 0, ux: 0, uy: 0, uz: 1, vx: 0, vy: 1, vz: 0 },
  { key: 'U', nx: 0, ny: -1, nz: 0, ux: 1, uy: 0, uz: 0, vx: 0, vy: 0, vz: 1 },
  { key: 'D', nx: 0, ny: 1, nz: 0, ux: 1, uy: 0, uz: 0, vx: 0, vy: 0, vz: -1 },
];

const COORDS: readonly CubieCoord[] = [-1, 0, 1];

// Precompute all 26 visible 3x3x3 cubies and their exact URFDLB 0..53 facelet indices
const CUBIES: readonly CubieDescriptor[] = (() => {
  const list: CubieDescriptor[] = [];
  for (const x of COORDS) {
    for (const y of COORDS) {
      for (const z of COORDS) {
        if (x === 0 && y === 0 && z === 0) continue;
        const stickers: Partial<Record<FaceChar, number>> = {};
        const uIdx = y === -1 ? 0 + (z + 1) * 3 + (x + 1) : -1;
        const rIdx = x === 1 ? 9 + (y + 1) * 3 + (1 - z) : -1;
        const fIdx = z === 1 ? 18 + (y + 1) * 3 + (x + 1) : -1;
        const dIdx = y === 1 ? 27 + (1 - z) * 3 + (x + 1) : -1;
        const lIdx = x === -1 ? 36 + (y + 1) * 3 + (z + 1) : -1;
        const bIdx = z === -1 ? 45 + (y + 1) * 3 + (1 - x) : -1;
        if (uIdx >= 0) stickers.U = uIdx;
        if (rIdx >= 0) stickers.R = rIdx;
        if (fIdx >= 0) stickers.F = fIdx;
        if (dIdx >= 0) stickers.D = dIdx;
        if (lIdx >= 0) stickers.L = lIdx;
        if (bIdx >= 0) stickers.B = bIdx;
        list.push({
          key: `${x},${y},${z}`,
          x,
          y,
          z,
          // Matches FACE_DEFS order: F, B, R, L, U, D
          stickerIdxByFace: [fIdx, bIdx, rIdx, lIdx, uIdx, dIdx],
          stickers,
        });
      }
    }
  }
  return list;
})();

// Precompute flat Float32Arrays for rounded body & sticker UV polygons
function buildFlatRoundedUV(half: number, radius: number, segments: number): Float32Array {
  const r = Math.min(radius, half * 0.9);
  const inner = half - r;
  const corners: [number, number, number][] = [
    [inner, -inner, -Math.PI / 2],
    [inner, inner, 0],
    [-inner, inner, Math.PI / 2],
    [-inner, -inner, Math.PI],
  ];
  const count = 4 * (segments + 1);
  const out = new Float32Array(count * 2);
  let k = 0;
  for (const [cx, cy, startAngle] of corners) {
    for (let s = 0; s <= segments; s++) {
      const a = startAngle + (s / segments) * (Math.PI / 2);
      out[k++] = cx + Math.cos(a) * r;
      out[k++] = cy + Math.sin(a) * r;
    }
  }
  return out;
}

// Slightly oversized plastic body (0.506) seals seams tightly so we need 0 ctx.stroke() calls!
const BODY_UV = buildFlatRoundedUV(0.506, 0.055, 2); // 12 pts
const BODY_PT_COUNT = BODY_UV.length >> 1;
// Sticker fills ~88% of each tile with sleek rounded corners matching Acubemy
const STICKER_UV = buildFlatRoundedUV(0.442, 0.115, 3); // 16 pts
const STICKER_PT_COUNT = STICKER_UV.length >> 1;

// Pre-allocated zero-GC scratch pool for drawCubeFrame (single-threaded synchronous draw)
const MAX_DRAW_SLOTS = 156;
interface DrawSlot {
  depth: number;
  hasSticker: boolean;
  stickerColor: string;
  bx: Float32Array;
  by: Float32Array;
  sx: Float32Array;
  sy: Float32Array;
}

const DRAW_POOL: DrawSlot[] = Array.from({ length: MAX_DRAW_SLOTS }, () => ({
  depth: 0,
  hasSticker: false,
  stickerColor: '',
  bx: new Float32Array(BODY_PT_COUNT),
  by: new Float32Array(BODY_PT_COUNT),
  sx: new Float32Array(STICKER_PT_COUNT),
  sy: new Float32Array(STICKER_PT_COUNT),
}));
const SORT_ORDER = new Int32Array(MAX_DRAW_SLOTS);

// Pre-allocated scratch 3x3 matrices (0 array allocations per frame!)
const M_TILT_X = new Float32Array(9);
const M_TILT_Y = new Float32Array(9);
const M_TILT = new Float32Array(9);
const M_QUAT = new Float32Array(9);
const M_TOP = new Float32Array(9);
const M_TILT_QUAT = new Float32Array(9);
const M_BASE = new Float32Array(9);
const M_TURN = new Float32Array(9);
const M_CUBIE = new Float32Array(9);

function setMat3Identity(out: Float32Array): void {
  out[0] = 1; out[1] = 0; out[2] = 0;
  out[3] = 0; out[4] = 1; out[5] = 0;
  out[6] = 0; out[7] = 0; out[8] = 1;
}

function setMat3Axis(out: Float32Array, axis: 'X' | 'Y' | 'Z', deg: number): void {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  if (axis === 'X') {
    out[0] = 1; out[1] = 0; out[2] = 0;
    out[3] = 0; out[4] = c; out[5] = -s;
    out[6] = 0; out[7] = s; out[8] = c;
  } else if (axis === 'Y') {
    out[0] = c; out[1] = 0; out[2] = s;
    out[3] = 0; out[4] = 1; out[5] = 0;
    out[6] = -s; out[7] = 0; out[8] = c;
  } else {
    out[0] = c; out[1] = -s; out[2] = 0;
    out[3] = s; out[4] = c; out[5] = 0;
    out[6] = 0; out[7] = 0; out[8] = 1;
  }
}

function setMat3Quat(out: Float32Array, q: Quaternion): void {
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  const xx = x * x;
  const yy = y * y;
  const zz = z * z;
  const xy = x * y;
  const xz = x * z;
  const yz = y * z;
  const wx = w * x;
  const wy = w * y;
  const wz = w * z;
  out[0] = 1 - 2 * (yy + zz); out[1] = 2 * (xy - wz);     out[2] = 2 * (xz + wy);
  out[3] = 2 * (xy + wz);     out[4] = 1 - 2 * (xx + zz); out[5] = 2 * (yz - wx);
  out[6] = 2 * (xz - wy);     out[7] = 2 * (yz + wx);     out[8] = 1 - 2 * (xx + yy);
}

function setMat3TopFace(out: Float32Array, topFace: FaceChar): void {
  switch (topFace) {
    case 'D': setMat3Axis(out, 'Z', 180); break;
    case 'F': setMat3Axis(out, 'X', 90); break;
    case 'B': setMat3Axis(out, 'X', -90); break;
    case 'R': setMat3Axis(out, 'Z', -90); break;
    case 'L': setMat3Axis(out, 'Z', 90); break;
    default: setMat3Identity(out); break;
  }
}

function mulMat3(out: Float32Array, a: Float32Array, b: Float32Array): void {
  const a0 = a[0]!, a1 = a[1]!, a2 = a[2]!;
  const a3 = a[3]!, a4 = a[4]!, a5 = a[5]!;
  const a6 = a[6]!, a7 = a[7]!, a8 = a[8]!;
  const b0 = b[0]!, b1 = b[1]!, b2 = b[2]!;
  const b3 = b[3]!, b4 = b[4]!, b5 = b[5]!;
  const b6 = b[6]!, b7 = b[7]!, b8 = b[8]!;
  out[0] = a0 * b0 + a1 * b3 + a2 * b6;
  out[1] = a0 * b1 + a1 * b4 + a2 * b7;
  out[2] = a0 * b2 + a1 * b5 + a2 * b8;
  out[3] = a3 * b0 + a4 * b3 + a5 * b6;
  out[4] = a3 * b1 + a4 * b4 + a5 * b7;
  out[5] = a3 * b2 + a4 * b5 + a5 * b8;
  out[6] = a6 * b0 + a7 * b3 + a8 * b6;
  out[7] = a6 * b1 + a7 * b4 + a8 * b7;
  out[8] = a6 * b2 + a7 * b5 + a8 * b8;
}

function applyMoveSafe(facelets: string, move: string): string | null {
  try {
    return applyMove(facelets, move);
  } catch {
    return null;
  }
}

function normalizeQuat(q: Quaternion): Quaternion {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-8) return IDENTITY_QUAT;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

function slerpQuat(a: Quaternion, b: Quaternion, t: number): Quaternion {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3];
  let bx = b[0], by = b[1], bz = b[2], bw = b[3];
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (dot > 0.9995) {
    return normalizeQuat([
      ax + t * (bx - ax),
      ay + t * (by - ay),
      az + t * (bz - az),
      aw + t * (bw - aw),
    ]);
  }
  const theta0 = Math.acos(Math.min(1, Math.max(-1, dot)));
  const sin0 = Math.sin(theta0);
  const wA = Math.sin((1 - t) * theta0) / sin0;
  const wB = Math.sin(t * theta0) / sin0;
  return normalizeQuat([
    wA * ax + wB * bx,
    wA * ay + wB * by,
    wA * az + wB * bz,
    wA * aw + wB * bw,
  ]);
}

function quatDiff(a: Quaternion, b: Quaternion): number {
  const dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 1 - Math.min(1, dot);
}

/** Crisp quartic ease-out: immediate responsive flick, ultra-silky magnetic lock. */
function easeOutQuart(t: number): number {
  const inv = 1 - t;
  const inv2 = inv * inv;
  return 1 - inv2 * inv2;
}

function drawCubeFrameZeroAlloc(
  ctx: CanvasRenderingContext2D,
  size: number,
  facelets: string,
  maskedIndices: ReadonlySet<number> | undefined,
  baseRot: Float32Array,
  turnSpec: LayerTurnSpec | null,
  turnDeg: number,
): void {
  ctx.clearRect(0, 0, size, size);

  const halfCanvas = size * 0.5;
  // Worst-case circumscribed corner radius (BODY_HALF=0.506 -> R≈2.609 at CAMERA_DIST=9.8)
  // projects to 0.27613 * focal. Keeping focal = 1.72 * size guarantees r_max <= 0.475 * size,
  // leaving a strict >=2.5% safety margin on all 4 edges across every gyro angle & 45° layer turn.
  const focal = size * 1.72;
  const hasTurn = Boolean(turnSpec && Math.abs(turnDeg) > 0.05);
  if (hasTurn && turnSpec) {
    setMat3Axis(M_TURN, turnSpec.axis, turnDeg);
    mulMat3(M_CUBIE, baseRot, M_TURN);
  }

  let drawCount = 0;

  for (let cIdx = 0; cIdx < CUBIES.length; cIdx++) {
    const cubie = CUBIES[cIdx]!;
    const isTurning = hasTurn && turnSpec!.match(cubie.x, cubie.y, cubie.z);
    const m = isTurning ? M_CUBIE : baseRot;
    const m0 = m[0]!, m1 = m[1]!, m2 = m[2]!;
    const m3 = m[3]!, m4 = m[4]!, m5 = m[5]!;
    const m6 = m[6]!, m7 = m[7]!, m8 = m[8]!;

    for (let fIdx = 0; fIdx < 6; fIdx++) {
      const f = FACE_DEFS[fIdx]!;
      const wnx = m0 * f.nx + m1 * f.ny + m2 * f.nz;
      const wny = m3 * f.nx + m4 * f.ny + m5 * f.nz;
      const wnz = m6 * f.nx + m7 * f.ny + m8 * f.nz;

      const lcx = cubie.x + f.nx * 0.5;
      const lcy = cubie.y + f.ny * 0.5;
      const lcz = cubie.z + f.nz * 0.5;

      const wcx = m0 * lcx + m1 * lcy + m2 * lcz;
      const wcy = m3 * lcx + m4 * lcy + m5 * lcz;
      const wcz = m6 * lcx + m7 * lcy + m8 * lcz;

      // Exact perspective back-face culling (camera at 0, 0, +CAMERA_DIST)
      const viewX = -wcx;
      const viewY = -wcy;
      const viewZ = CAMERA_DIST - wcz;
      if (wnx * viewX + wny * viewY + wnz * viewZ <= 0.001) {
        continue;
      }

      const wux = m0 * f.ux + m1 * f.uy + m2 * f.uz;
      const wuy = m3 * f.ux + m4 * f.uy + m5 * f.uz;
      const wuz = m6 * f.ux + m7 * f.uy + m8 * f.uz;

      const wvx = m0 * f.vx + m1 * f.vy + m2 * f.vz;
      const wvy = m3 * f.vx + m4 * f.vy + m5 * f.vz;
      const wvz = m6 * f.vx + m7 * f.vy + m8 * f.vz;

      const slot = DRAW_POOL[drawCount]!;
      slot.depth = viewX * viewX + viewY * viewY + viewZ * viewZ;

      // Project body polygon in-place
      for (let i = 0; i < BODY_PT_COUNT; i++) {
        const u = BODY_UV[i << 1]!;
        const v = BODY_UV[(i << 1) | 1]!;
        const px = wcx + wux * u + wvx * v;
        const py = wcy + wuy * u + wvy * v;
        const pz = wcz + wuz * u + wvz * v;
        const denom = CAMERA_DIST - pz;
        const sc = focal / (denom > 0.5 ? denom : 0.5);
        slot.bx[i] = halfCanvas + px * sc;
        slot.by[i] = halfCanvas + py * sc;
      }

      const stickerIdx = cubie.stickerIdxByFace[fIdx]!;
      if (stickerIdx >= 0) {
        const ch = facelets[stickerIdx] ?? f.key;
        const isMasked = maskedIndices !== undefined && maskedIndices.has(stickerIdx);
        if (isMasked) {
          slot.stickerColor = MASK_SHADED_COLOR;
        } else {
          const lut = SHADE_LUT[ch];
          if (lut) {
            const rawLight = wnz * 0.65 - wny * 0.48;
            const clamped = rawLight < 0 ? 0 : rawLight > 1 ? 1 : rawLight;
            const lutIdx = Math.round(clamped * (LIGHT_LUT_STEPS - 1));
            slot.stickerColor = lut[lutIdx]!;
          } else {
            slot.stickerColor = MASK_SHADED_COLOR;
          }
        }
        slot.hasSticker = true;

        for (let i = 0; i < STICKER_PT_COUNT; i++) {
          const u = STICKER_UV[i << 1]!;
          const v = STICKER_UV[(i << 1) | 1]!;
          const px = wcx + wux * u + wvx * v;
          const py = wcy + wuy * u + wvy * v;
          const pz = wcz + wuz * u + wvz * v;
          const denom = CAMERA_DIST - pz;
          const sc = focal / (denom > 0.5 ? denom : 0.5);
          slot.sx[i] = halfCanvas + px * sc;
          slot.sy[i] = halfCanvas + py * sc;
        }
      } else {
        slot.hasSticker = false;
      }

      SORT_ORDER[drawCount] = drawCount;
      drawCount += 1;
    }
  }

  // In-place insertion sort farthest -> nearest (fastest possible on n <= 54, 0 allocations)
  for (let i = 1; i < drawCount; i++) {
    const keyIdx = SORT_ORDER[i]!;
    const keyDepth = DRAW_POOL[keyIdx]!.depth;
    let j = i - 1;
    while (j >= 0 && DRAW_POOL[SORT_ORDER[j]!]!.depth < keyDepth) {
      SORT_ORDER[j + 1] = SORT_ORDER[j]!;
      j -= 1;
    }
    SORT_ORDER[j + 1] = keyIdx;
  }

  for (let s = 0; s < drawCount; s++) {
    const item = DRAW_POOL[SORT_ORDER[s]!]!;

    // 1. Sleek molded dark plastic cubie body (no redundant stroke!)
    ctx.beginPath();
    ctx.moveTo(item.bx[0]!, item.by[0]!);
    for (let i = 1; i < BODY_PT_COUNT; i++) {
      ctx.lineTo(item.bx[i]!, item.by[i]!);
    }
    ctx.closePath();
    ctx.fillStyle = PLASTIC_HEX;
    ctx.fill();

    // 2. Smooth rounded-corner sticker
    if (item.hasSticker) {
      ctx.beginPath();
      ctx.moveTo(item.sx[0]!, item.sy[0]!);
      for (let i = 1; i < STICKER_PT_COUNT; i++) {
        ctx.lineTo(item.sx[i]!, item.sy[i]!);
      }
      ctx.closePath();
      ctx.fillStyle = item.stickerColor;
      ctx.fill();
    }
  }
}

/** Memoized accessible / diagnostic 54-sticker mirror (never touches DOM during gyro/animation). */
const AccessibleStickerMirror = memo(function AccessibleStickerMirror({
  facelets,
}: {
  facelets: string;
}) {
  return (
    <>
      {CUBIES.map((c) =>
        (Object.entries(c.stickers) as [FaceChar, number][]).map(([faceKey, idx]) => (
          <span
            key={idx}
            data-face={faceKey}
            data-sticker-index={idx}
            data-sticker-color={facelets[idx] ?? faceKey}
          />
        )),
      )}
    </>
  );
});

export const Cube3D = memo(function Cube3D({
  facelets,
  size = 200,
  quaternion = null,
  followLiveGyro = false,
  topFace = 'U',
  straightFront = false,
  lastMove = null,
  maskedIndices,
  dimmed = false,
  hoverFloat = false,
  className = '',
}: Cube3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);

  // Track move transitions synchronously with a STRICTLY MONOTONIC turnId so paused turns
  // never collide with `lastQueuedTurnId`, and multi-move React batches recover every turn!
  const [turnState, setTurnState] = useState<{
    prevFacelets: string;
    turnId: number;
    activeTurn: { id: number; spec: LayerTurnSpec } | null;
    pendingBatch: readonly { id: number; spec: LayerTurnSpec; postFacelets: string }[];
  }>({
    prevFacelets: facelets,
    turnId: 0,
    activeTurn: null,
    pendingBatch: [],
  });

  if (facelets !== turnState.prevFacelets) {
    const matchedMove =
      lastMove && applyMoveSafe(turnState.prevFacelets, lastMove) === facelets
        ? lastMove
        : inferSingleMove(turnState.prevFacelets, facelets);

    if (matchedMove) {
      const spec = getLayerTurnSpec(matchedMove);
      if (spec) {
        const nextId = turnState.turnId + 1;
        setTurnState({
          prevFacelets: facelets,
          turnId: nextId,
          activeTurn: { id: nextId, spec },
          pendingBatch: [{ id: nextId, spec, postFacelets: facelets }],
        });
      } else {
        setTurnState({
          prevFacelets: facelets,
          turnId: turnState.turnId,
          activeTurn: null,
          pendingBatch: [],
        });
      }
    } else {
      const livePath = findLiveMovePath(turnState.prevFacelets, facelets);
      const batch: { id: number; spec: LayerTurnSpec; postFacelets: string }[] = [];
      let nextId = turnState.turnId;
      if (livePath) {
        for (const step of livePath) {
          const spec = getLayerTurnSpec(step.move);
          if (spec) {
            nextId += 1;
            batch.push({ id: nextId, spec, postFacelets: step.postFacelets });
          }
        }
      }
      const lastItem = batch[batch.length - 1];
      setTurnState({
        prevFacelets: facelets,
        turnId: nextId,
        activeTurn: lastItem ? { id: lastItem.id, spec: lastItem.spec } : null,
        pendingBatch: batch,
      });
    }
  }

  const activeTurn = turnState.activeTurn;

  const initialQuat = quaternion
    ? normalizeQuat(quaternion)
    : followLiveGyro && getLiveGyro()
      ? normalizeQuat(getLiveGyro()!)
      : IDENTITY_QUAT;

  // Mutable native-VSync 120fps/240fps engine state (never triggers React re-renders!)
  const animRef = useRef<{
    rafId: number | null;
    mounted: boolean;
    lastFrameTs: number;
    lastActivityTs: number;
    lastGyroPacketTs: number;
    gyroIntervalMs: number;
    currentQuat: Quaternion;
    targetQuat: Quaternion;
    currentTiltX: number;
    currentTiltY: number;
    targetTiltX: number;
    targetTiltY: number;
    queue: QueuedTurn[];
    lastQueuedTurnId: number;
    facelets: string;
    topFace: FaceChar;
    size: number;
    lastCanvasPx: number;
    maskedIndices: ReadonlySet<number> | undefined;
    reducedMotion: boolean;
  }>({
    rafId: null,
    mounted: true,
    lastFrameTs: 0,
    lastActivityTs: 0,
    lastGyroPacketTs: 0,
    gyroIntervalMs: 90,
    currentQuat: initialQuat,
    targetQuat: initialQuat,
    currentTiltX: -24,
    currentTiltY: straightFront ? 0 : -32,
    targetTiltX: -24,
    targetTiltY: straightFront ? 0 : -32,
    queue: [],
    lastQueuedTurnId: 0,
    facelets,
    topFace,
    size,
    lastCanvasPx: 0,
    maskedIndices,
    reducedMotion: false,
  });

  const getCtx = useCallback((): CanvasRenderingContext2D | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    if (!ctxRef.current) {
      // Request low-latency desynchronized swap chain on Chrome/Android/Edge when available
      ctxRef.current =
        canvas.getContext('2d', { alpha: true, desynchronized: true }) ??
        canvas.getContext('2d');
    }
    return ctxRef.current;
  }, []);

  const renderFrame = useCallback(
    (nowTs: number, advanceClock: boolean) => {
      const st = animRef.current;
      const canvas = canvasRef.current;
      const ctx = getCtx();
      if (!canvas || !ctx) {
        st.rafId = null;
        return;
      }

      const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      const targetPx = Math.round(st.size * dpr);
      if (st.lastCanvasPx !== targetPx || canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
        st.lastCanvasPx = targetPx;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Exact frame-to-frame dt (8.33ms on 120Hz ProMotion, 4.16ms on 240Hz, 16.67ms on 60Hz)
      const dtMs = advanceClock
        ? st.lastFrameTs > 0
          ? Math.min(34, Math.max(1, nowTs - st.lastFrameTs))
          : 8.33
        : 0;
      if (advanceClock) {
        st.lastFrameTs = nowTs;
      }
      const dtSec = dtMs * 0.001;

      if (st.reducedMotion) {
        st.currentQuat = st.targetQuat;
        st.currentTiltX = st.targetTiltX;
        st.currentTiltY = st.targetTiltY;
      } else if (dtSec > 0) {
        // Packet-paced continuous SLERP: adapts smoothly to GAN i4's ~10.6Hz (90ms) IMU cadence
        // so the 3D cube glides continuously across the full 90ms window at 120fps with zero 10Hz stepping,
        // while automatically tightening on higher-Hz IMU streams!
        const gyroOmega = Math.max(13, Math.min(30, 1.65 / (st.gyroIntervalMs * 0.001)));
        const gyroAlpha = 1 - Math.exp(-dtSec * gyroOmega);
        st.currentQuat = slerpQuat(st.currentQuat, st.targetQuat, gyroAlpha);
        const tiltAlpha = 1 - Math.exp(-dtSec * 22);
        st.currentTiltX += (st.targetTiltX - st.currentTiltX) * tiltAlpha;
        st.currentTiltY += (st.targetTiltY - st.currentTiltY) * tiltAlpha;
      }

      // Advance queued 3D layer turn animation with seamless overflow carry-over
      let drawFacelets = st.facelets;
      let activeSpec: LayerTurnSpec | null = null;
      let turnDeg = 0;

      if (st.queue.length > 0 && advanceClock) {
        let speedMult = 1 + (st.queue.length - 1) * 0.85;
        st.queue[0]!.elapsedMs += dtMs * speedMult;

        while (st.queue.length > 0) {
          const head = st.queue[0]!;
          const isDouble = Math.abs(head.spec.fromDeg) >= 170;
          const duration = isDouble ? 165 : 112;
          if (head.elapsedMs >= duration) {
            const overflow = head.elapsedMs - duration;
            const finishedId = head.id;
            st.queue.shift();
            if (st.queue.length === 0) {
              setTurnState((curr) =>
                curr.activeTurn?.id === finishedId ? { ...curr, activeTurn: null } : curr,
              );
              break;
            }
            // Carry leftover frame time seamlessly into the next turn (0 stutter in fast TPS bursts!)
            speedMult = 1 + (st.queue.length - 1) * 0.85;
            st.queue[0]!.elapsedMs += overflow;
          } else {
            const t = head.elapsedMs / duration;
            drawFacelets = head.postFacelets;
            activeSpec = head.spec;
            turnDeg = head.spec.fromDeg * (1 - easeOutQuart(t));
            break;
          }
        }
      } else if (st.queue.length > 0) {
        const head = st.queue[0]!;
        const isDouble = Math.abs(head.spec.fromDeg) >= 170;
        const duration = isDouble ? 165 : 112;
        const t = Math.min(1, head.elapsedMs / duration);
        drawFacelets = head.postFacelets;
        activeSpec = head.spec;
        turnDeg = head.spec.fromDeg * (1 - easeOutQuart(t));
      }

      // Compose base rotation matrix strictly in pre-allocated scratch buffers
      if (Math.abs(st.currentTiltX) < 0.05 && Math.abs(st.currentTiltY) < 0.05) {
        setMat3Identity(M_TILT);
      } else {
        setMat3Axis(M_TILT_X, 'X', st.currentTiltX);
        setMat3Axis(M_TILT_Y, 'Y', st.currentTiltY);
        mulMat3(M_TILT, M_TILT_X, M_TILT_Y);
      }
      setMat3Quat(M_QUAT, st.currentQuat);
      setMat3TopFace(M_TOP, st.topFace);
      // Apply topFace before body-frame gyro quaternion so Gyro x/y/z works accurately
      // in both White-top (`topFace="U"`) and Yellow-top / White-bottom (`topFace="D"`) holds!
      mulMat3(M_TILT_QUAT, M_TILT, M_TOP);
      mulMat3(M_BASE, M_TILT_QUAT, M_QUAT);

      drawCubeFrameZeroAlloc(
        ctx,
        st.size,
        drawFacelets,
        st.maskedIndices,
        M_BASE,
        activeSpec,
        turnDeg,
      );
    },
    [getCtx],
  );

  // Stable persistent VSync loop starter — NEVER cancels an already running RAF!
  const wakeLoop = useCallback(
    (drawImmediatelyIfIdle = false) => {
      const st = animRef.current;
      if (!st.mounted) return;
      st.lastActivityTs = performance.now();

      if (st.rafId !== null) {
        // Already phase-locked to display VSync; next hardware frame picks up new state seamlessly!
        return;
      }

      if (drawImmediatelyIfIdle) {
        renderFrame(st.lastActivityTs, false);
      }

      const tick = (nowTs: number) => {
        if (!st.mounted) {
          st.rafId = null;
          return;
        }
        renderFrame(nowTs, true);

        const withinWarmWindow = nowTs - st.lastActivityTs < VSYNC_IDLE_GRACE_MS;
        const stillMoving =
          st.queue.length > 0 ||
          quatDiff(st.currentQuat, st.targetQuat) > 5e-6 ||
          Math.abs(st.currentTiltX - st.targetTiltX) > 0.02 ||
          Math.abs(st.currentTiltY - st.targetTiltY) > 0.02;

        if (stillMoving || withinWarmWindow) {
          st.rafId = window.requestAnimationFrame(tick);
        } else {
          st.currentQuat = st.targetQuat;
          st.currentTiltX = st.targetTiltX;
          st.currentTiltY = st.targetTiltY;
          renderFrame(nowTs, false);
          st.rafId = null;
          st.lastFrameTs = 0;
        }
      };

      st.lastFrameTs = 0;
      st.rafId = window.requestAnimationFrame(tick);
    },
    [renderFrame],
  );

  // Subscribe directly to the high-frequency live gyro bus (ZERO React re-renders during gyro motion!)
  useEffect(() => {
    if (!followLiveGyro || quaternion !== null) return;
    const st = animRef.current;
    const latest = getLiveGyro();
    if (latest) {
      st.targetQuat = normalizeQuat(latest);
      wakeLoop(false);
    }
    return subscribeLiveGyro((q) => {
      const now = performance.now();
      if (st.lastGyroPacketTs > 0) {
        const dt = now - st.lastGyroPacketTs;
        if (dt >= 15 && dt <= 240) {
          st.gyroIntervalMs = Math.max(
            25,
            Math.min(140, st.gyroIntervalMs * 0.78 + dt * 0.22),
          );
        }
      }
      st.lastGyroPacketTs = now;
      st.targetQuat = q ? normalizeQuat(q) : IDENTITY_QUAT;
      wakeLoop(false);
    });
  }, [followLiveGyro, quaternion, wakeLoop]);

  // Sync discrete React props into engine state WITHOUT ever cancelling the running VSync loop
  useEffect(() => {
    const st = animRef.current;
    st.reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    st.facelets = facelets;
    st.topFace = topFace;
    st.size = size;
    st.maskedIndices = maskedIndices;
    st.targetTiltX = -24;
    st.targetTiltY = straightFront ? 0 : -32;

    if (quaternion !== null) {
      st.targetQuat = normalizeQuat(quaternion);
    } else if (!followLiveGyro) {
      st.targetQuat = IDENTITY_QUAT;
    }

    let enqueuedAny = false;
    if (turnState.pendingBatch.length > 0) {
      for (const item of turnState.pendingBatch) {
        if (item.id > st.lastQueuedTurnId) {
          st.lastQueuedTurnId = item.id;
          enqueuedAny = true;
          if (!st.reducedMotion) {
            st.queue.push({
              id: item.id,
              spec: item.spec,
              postFacelets: item.postFacelets,
              elapsedMs: 0,
            });
          }
        }
      }
      if (st.queue.length > 8) {
        st.queue.splice(0, st.queue.length - 8);
      }
    }

    if (!enqueuedAny && !activeTurn && st.queue.length > 0 && st.lastQueuedTurnId > 0) {
      // Clear queue only on genuine non-turn jumps (scramble reset / sync)
      const tail = st.queue[st.queue.length - 1];
      if (tail && tail.postFacelets !== facelets) {
        st.queue.length = 0;
      }
    }

    const needsMotion =
      st.queue.length > 0 ||
      quatDiff(st.currentQuat, st.targetQuat) > 5e-6 ||
      Math.abs(st.currentTiltX - st.targetTiltX) > 0.02 ||
      Math.abs(st.currentTiltY - st.targetTiltY) > 0.02;

    if (needsMotion) {
      wakeLoop(st.lastCanvasPx === 0);
    } else if (st.rafId === null) {
      renderFrame(performance.now(), false);
    }
  }, [
    facelets,
    size,
    quaternion,
    followLiveGyro,
    topFace,
    straightFront,
    maskedIndices,
    activeTurn,
    turnState.pendingBatch,
    wakeLoop,
    renderFrame,
  ]);

  // Lifecycle cleanup on unmount only
  useEffect(() => {
    const st = animRef.current;
    st.mounted = true;
    return () => {
      st.mounted = false;
      if (st.rafId !== null) {
        window.cancelAnimationFrame(st.rafId);
        st.rafId = null;
      }
      ctxRef.current = null;
    };
  }, []);

  const turningCubies = activeTurn
    ? CUBIES.filter((c) => activeTurn.spec.match(c.x, c.y, c.z))
    : [];

  return (
    <div
      data-testid="cube-3d"
      data-straight-front={straightFront ? 'true' : 'false'}
      data-top-face={topFace}
      data-has-quaternion={quaternion ? 'true' : 'false'}
      data-quat={quaternion ? quaternion.map((v) => v.toFixed(2)).join(',') : ''}
      data-turning-move={activeTurn?.spec.move ?? ''}
      className={`relative flex items-center justify-center select-none ${dimmed ? 'opacity-20' : ''} ${hoverFloat && !dimmed ? 'animate-cube-float' : ''} transition-opacity duration-200 ${className}`}
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-label="Mô hình khối Rubik 3x3x3 3D"
      role="img"
    >
      {/* Zero-Allocation VSync-Locked 120fps/240fps High-DPI Canvas */}
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          display: 'block',
          willChange: 'transform',
        }}
      />

      {/* Lightweight Accessible / Diagnostic DOM State Mirror */}
      <div className="sr-only" aria-hidden="true">
        <AccessibleStickerMirror facelets={facelets} />
        {activeTurn && turningCubies.length > 0 && (
          <div
            data-testid="cube-turning-pivot"
            onAnimationEnd={() => {
              const finishedId = activeTurn.id;
              setTurnState((curr) =>
                curr.activeTurn?.id === finishedId ? { ...curr, activeTurn: null } : curr,
              );
            }}
            style={{ '--turn-deg': `${activeTurn.spec.fromDeg}deg` } as CSSProperties}
          >
            {turningCubies.map((c) => (
              <span key={c.key} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
});
