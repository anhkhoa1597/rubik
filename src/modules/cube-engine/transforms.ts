import { type MoveToken, formatAlg, invertAlg, parseAlg, simplifyAlg } from './alg';
import {
  SOLVED_FACELETS,
  applyAlg,
  getNormalizedFacelets,
  type BaseMove,
  type FaceChar,
} from './state';

export type SlotDirection = 'FR' | 'FL' | 'BR' | 'BL';
export type AngleDirection = '0' | '90' | '180' | '270';
export type DirectionId = SlotDirection | AngleDirection;

interface MappedMove {
  base: BaseMove;
  flip: boolean;
}

// One 90° clockwise conjugation around Y (y' · M · y):
// Old F -> L, Old L -> B, Old B -> R, Old R -> F.
const Y_CW_MAP: Record<BaseMove, MappedMove> = {
  U: { base: 'U', flip: false },
  D: { base: 'D', flip: false },
  F: { base: 'L', flip: false },
  L: { base: 'B', flip: false },
  B: { base: 'R', flip: false },
  R: { base: 'F', flip: false },
  u: { base: 'u', flip: false },
  d: { base: 'd', flip: false },
  f: { base: 'l', flip: false },
  l: { base: 'b', flip: false },
  b: { base: 'r', flip: false },
  r: { base: 'f', flip: false },
  M: { base: 'S', flip: true },  // M follows L -> follows B -> S'
  E: { base: 'E', flip: false },
  S: { base: 'M', flip: false }, // S follows F -> follows L -> M
  x: { base: 'z', flip: false }, // x follows R -> follows F -> z
  y: { base: 'y', flip: false },
  z: { base: 'x', flip: true },  // z follows F -> follows L -> x'
};

// Mirror across the Left-Right (M) plane: swaps L <-> R, reverses U, D, F, B, E, S, y, z.
const MIRROR_LR_MAP: Record<BaseMove, MappedMove> = {
  R: { base: 'L', flip: true },
  L: { base: 'R', flip: true },
  r: { base: 'l', flip: true },
  l: { base: 'r', flip: true },
  U: { base: 'U', flip: true },
  D: { base: 'D', flip: true },
  u: { base: 'u', flip: true },
  d: { base: 'd', flip: true },
  F: { base: 'F', flip: true },
  B: { base: 'B', flip: true },
  f: { base: 'f', flip: true },
  b: { base: 'b', flip: true },
  M: { base: 'M', flip: false },
  E: { base: 'E', flip: true },
  S: { base: 'S', flip: true },
  x: { base: 'x', flip: false },
  y: { base: 'y', flip: true },
  z: { base: 'z', flip: true },
};

// Mirror across the Front-Back (S) plane: swaps F <-> B, reverses R, L, U, D, M, E, x, y.
const MIRROR_FB_MAP: Record<BaseMove, MappedMove> = {
  F: { base: 'B', flip: true },
  B: { base: 'F', flip: true },
  f: { base: 'b', flip: true },
  b: { base: 'f', flip: true },
  R: { base: 'R', flip: true },
  L: { base: 'L', flip: true },
  r: { base: 'r', flip: true },
  l: { base: 'l', flip: true },
  U: { base: 'U', flip: true },
  D: { base: 'D', flip: true },
  u: { base: 'u', flip: true },
  d: { base: 'd', flip: true },
  M: { base: 'M', flip: true },
  E: { base: 'E', flip: true },
  S: { base: 'S', flip: false },
  x: { base: 'x', flip: true },
  y: { base: 'y', flip: true },
  z: { base: 'z', flip: false },
};

function applyMap(tokens: readonly MoveToken[], map: Record<BaseMove, MappedMove>): MoveToken[] {
  return tokens.map((t) => {
    const mapped = map[t.base];
    const amount: 1 | 2 | 3 =
      t.amount === 2 ? 2 : mapped.flip ? (t.amount === 1 ? 3 : 1) : t.amount;
    return { base: mapped.base, amount };
  });
}

// 180° Z-rotation conjugation (z2 · M · z2): converts between GAN i4 native White-on-top
// frame and standard CFOP White-bottom / Yellow-top / Green-front solving frame!
// Swaps U <-> D and R <-> L while keeping F and B unchanged.
const Z2_MAP: Record<BaseMove, MappedMove> = {
  U: { base: 'D', flip: false },
  D: { base: 'U', flip: false },
  R: { base: 'L', flip: false },
  L: { base: 'R', flip: false },
  F: { base: 'F', flip: false },
  B: { base: 'B', flip: false },
  u: { base: 'd', flip: false },
  d: { base: 'u', flip: false },
  r: { base: 'l', flip: false },
  l: { base: 'r', flip: false },
  f: { base: 'f', flip: false },
  b: { base: 'b', flip: false },
  M: { base: 'M', flip: true },
  E: { base: 'E', flip: true },
  S: { base: 'S', flip: false },
  x: { base: 'x', flip: true },
  y: { base: 'y', flip: true },
  z: { base: 'z', flip: false },
};

const Z2_COLOR_SWAP: Record<string, string> = {
  U: 'D',
  D: 'U',
  R: 'L',
  L: 'R',
  F: 'F',
  B: 'B',
};

/** Maps a single move between White-on-top (GAN native) and Yellow-on-top / White-on-bottom / Green-front (z2). */
export function mapMoveZ2(move: string): string {
  const tokens = parseAlg(move);
  if (tokens.length === 0) return move;
  return formatAlg(applyMap(tokens, Z2_MAP));
}

/** Maps an entire algorithm between White-on-top (GAN native) and Yellow-on-top / White-on-bottom / Green-front (z2). */
export function mapAlgZ2(alg: string): string {
  return formatAlg(applyMap(parseAlg(alg), Z2_MAP));
}

/**
 * Converts a physical GAN i4 facelets string (White=U, Yellow=D, Green=F) into the
 * Yellow-top / White-bottom / Green-front CFOP canonical frame (where U=Yellow top, D=White bottom, F=Green front).
 * Satisfies: relabelFaceletsZ2(applyAlg(SOLVED, mapAlgZ2(alg))) === applyAlg(SOLVED, alg).
 */
export function relabelFaceletsZ2(facelets: string): string {
  if (facelets.length !== 54) return facelets;
  const rotated = applyAlg(facelets, 'z2');
  let out = '';
  for (let i = 0; i < 54; i++) {
    const ch = rotated[i]!;
    out += Z2_COLOR_SWAP[ch] ?? ch;
  }
  return out;
}

export function rotateAlgY(alg: string, quarterTurnsCW: 0 | 1 | 2 | 3): string {
  let tokens = parseAlg(alg);
  for (let i = 0; i < quarterTurnsCW; i++) {
    tokens = applyMap(tokens, Y_CW_MAP);
  }
  return formatAlg(tokens);
}

export function mirrorAlgLR(alg: string): string {
  return formatAlg(applyMap(parseAlg(alg), MIRROR_LR_MAP));
}

export function mirrorAlgFB(alg: string): string {
  return formatAlg(applyMap(parseAlg(alg), MIRROR_FB_MAP));
}

/**
 * Transforms a base Front-Right (FR) F2L/AF2L algorithm to any of the 4 F2L slots:
 * - FR: identity
 * - FL: Left-Right mirror
 * - BR: Front-Back mirror
 * - BL: 180° Y-rotation (LR + FB mirror)
 */
export function transformAlgForSlot(frAlg: string, slot: SlotDirection): string {
  switch (slot) {
    case 'FR':
      return formatAlg(parseAlg(frAlg));
    case 'FL':
      return mirrorAlgLR(frAlg);
    case 'BR':
      return mirrorAlgFB(frAlg);
    case 'BL':
      return rotateAlgY(frAlg, 2);
  }
}

type CubeFrame = Record<FaceChar, FaceChar>;

const IDENTITY_FRAME: CubeFrame = {
  U: 'U',
  R: 'R',
  F: 'F',
  D: 'D',
  L: 'L',
  B: 'B',
};

function rotateFrameOnce(f: CubeFrame, axis: 'x' | 'y' | 'z'): CubeFrame {
  if (axis === 'x') {
    return { U: f.F, B: f.U, D: f.B, F: f.D, R: f.R, L: f.L };
  }
  if (axis === 'y') {
    return { F: f.R, L: f.F, B: f.L, R: f.B, U: f.U, D: f.D };
  }
  return { U: f.L, R: f.U, D: f.R, L: f.D, F: f.F, B: f.B };
}

function rotateFrame(f: CubeFrame, axis: 'x' | 'y' | 'z', count: 1 | 2 | 3): CubeFrame {
  let curr = f;
  for (let i = 0; i < count; i++) {
    curr = rotateFrameOnce(curr, axis);
  }
  return curr;
}

/**
 * Expands ANY WCA/SiGN algorithm (including x/y/z rotations, r/l/u/d/f/b wide moves,
 * and M/E/S slice moves) into a 100% mathematically equivalent sequence of pure outer-face
 * moves (`U, R, F, D, L, B`) so physical smart cubes (like GAN i4) can execute and track
 * every case setup without ever blocking on un-emittable rotation or slice tokens.
 */
export function expandToPhysicalOuterMoves(alg: string): string {
  const tokens = parseAlg(alg);
  let frame: CubeFrame = IDENTITY_FRAME;
  const out: MoveToken[] = [];

  for (const tok of tokens) {
    const { base, amount } = tok;
    switch (base) {
      case 'U':
      case 'R':
      case 'F':
      case 'D':
      case 'L':
      case 'B':
        out.push({ base: frame[base], amount });
        break;
      case 'x':
      case 'y':
      case 'z':
        frame = rotateFrame(frame, base, amount);
        break;
      case 'r':
        out.push({ base: frame.L, amount });
        frame = rotateFrame(frame, 'x', amount);
        break;
      case 'l':
        out.push({ base: frame.R, amount });
        frame = rotateFrame(frame, 'x', amount === 2 ? 2 : amount === 1 ? 3 : 1);
        break;
      case 'u':
        out.push({ base: frame.D, amount });
        frame = rotateFrame(frame, 'y', amount);
        break;
      case 'd':
        out.push({ base: frame.U, amount });
        frame = rotateFrame(frame, 'y', amount === 2 ? 2 : amount === 1 ? 3 : 1);
        break;
      case 'f':
        out.push({ base: frame.B, amount });
        frame = rotateFrame(frame, 'z', amount);
        break;
      case 'b':
        out.push({ base: frame.F, amount });
        frame = rotateFrame(frame, 'z', amount === 2 ? 2 : amount === 1 ? 3 : 1);
        break;
      case 'M': {
        const oppAmt: 1 | 2 | 3 = amount === 2 ? 2 : amount === 1 ? 3 : 1;
        out.push({ base: frame.L, amount: oppAmt }, { base: frame.R, amount });
        frame = rotateFrame(frame, 'x', oppAmt);
        break;
      }
      case 'E': {
        const oppAmt: 1 | 2 | 3 = amount === 2 ? 2 : amount === 1 ? 3 : 1;
        out.push({ base: frame.D, amount: oppAmt }, { base: frame.U, amount });
        frame = rotateFrame(frame, 'y', oppAmt);
        break;
      }
      case 'S': {
        const oppAmt: 1 | 2 | 3 = amount === 2 ? 2 : amount === 1 ? 3 : 1;
        out.push({ base: frame.F, amount: oppAmt }, { base: frame.B, amount });
        frame = rotateFrame(frame, 'z', amount);
        break;
      }
    }
  }

  // If the algorithm leaves a net cube rotation `R_net` (frame !== IDENTITY_FRAME),
  // conjugate the emitted outer moves by `R_net^-1` (i.e. map each physical face through
  // inverse(frame)) so that `SOLVED -> expand(inv(alg)) -> alg` ALWAYS solves cleanly back
  // to a solved cube with zero un-emittable rotation tokens!
  const invFrame: CubeFrame = {
    U: 'U',
    R: 'R',
    F: 'F',
    D: 'D',
    L: 'L',
    B: 'B',
  };
  for (const vf of ['U', 'R', 'F', 'D', 'L', 'B'] as const) {
    invFrame[frame[vf]] = vf;
  }

  const conjugated: MoveToken[] = out.map((t) => ({
    base: invFrame[t.base as FaceChar],
    amount: t.amount,
  }));

  return formatAlg(simplifyAlg(conjugated));
}

/**
 * Computes the exact pure outer-face starting setup (Yellow on U, Green on F)
 * from which executing `algMoves` directly solves the cube.
 * Used by Training, CaseDetailSheet, and Post-Solve Suggestions so the recognition
 * diagram matches the live 3D cube and executable formula sticker-for-sticker.
 */
export function getAlgStartSetup(algMoves: string, fallbackSetup = ''): string {
  const trimmed = algMoves.trim();
  if (!trimmed) return fallbackSetup;
  try {
    const inverted = formatAlg(invertAlg(trimmed));
    const expanded = expandToPhysicalOuterMoves(inverted);
    return expanded || fallbackSetup;
  } catch {
    return fallbackSetup;
  }
}

// Lower 2 layers (D face 27..35 + middle/bottom rows of R/F/L/B) + U center (4)
const F2L_AND_CENTER_INDICES: readonly number[] = [
  4,
  12, 13, 14, 15, 16, 17,
  21, 22, 23, 24, 25, 26,
  27, 28, 29, 30, 31, 32, 33, 34, 35,
  39, 40, 41, 42, 43, 44,
  48, 49, 50, 51, 52, 53,
];

const pureLlCache = new Map<string, boolean>();

function isPureLastLayerAlg(canonicalAlg: string): boolean {
  const cached = pureLlCache.get(canonicalAlg);
  if (cached !== undefined) return cached;
  const after = getNormalizedFacelets(applyAlg(SOLVED_FACELETS, canonicalAlg));
  let preservesF2l = true;
  for (let i = 0; i < F2L_AND_CENTER_INDICES.length; i++) {
    const idx = F2L_AND_CENTER_INDICES[i]!;
    if (after[idx] !== SOLVED_FACELETS[idx]) {
      preservesF2l = false;
      break;
    }
  }
  // Also ensure the raw alg doesn't end with a tilted U center (so post-AUF turns U properly)
  if (preservesF2l) {
    const rawAfter = applyAlg(SOLVED_FACELETS, canonicalAlg);
    if (rawAfter[4] !== 'U') {
      preservesF2l = false;
    }
  }
  pureLlCache.set(canonicalAlg, preservesF2l);
  return preservesF2l;
}

/**
 * Transforms a base Last Layer (OLL/PLL/COLL/WV/ZBLL/OLLCP) algorithm to any of the 4
 * horizontal viewing angles (0°, 90°, 180°, 270°).
 *
 * For true Last Layer algorithms (which preserve F2L and keep the U center on top),
 * uses real speedcuber AUF conjugation (`U' · alg · U`, `U2 · alg · U2`, `U · alg · U'`)
 * so algorithms stay 100% fingertrick-friendly (never producing awkward `z' B' D2` or `r B r' b' S'`).
 * Falls back cleanly to `rotateAlgY` for F2L-modifying subsets like WV.
 */
export function transformAlgForAngle(baseAlg: string, angle: AngleDirection): string {
  const canonical = formatAlg(parseAlg(baseAlg));
  if (angle === '0') return canonical;

  const k: 1 | 2 | 3 = angle === '90' ? 1 : angle === '180' ? 2 : 3;
  if (isPureLastLayerAlg(canonical)) {
    const preAuf = k === 1 ? "U'" : k === 2 ? 'U2' : 'U';
    const postAuf = k === 1 ? 'U' : k === 2 ? 'U2' : "U'";
    return formatAlg(simplifyAlg(parseAlg(`${preAuf} ${canonical} ${postAuf}`)));
  }

  return rotateAlgY(canonical, k);
}
