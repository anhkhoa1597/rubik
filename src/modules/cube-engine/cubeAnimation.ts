import { parseAlg } from './alg';
import { applyMove, type BaseMove } from './state';

export type CubieCoord = -1 | 0 | 1;

export interface LayerTurnSpec {
  move: string;
  axis: 'X' | 'Y' | 'Z';
  /** Starting inverse rotation angle in degrees; animates smoothly from `fromDeg` -> `0deg`. */
  fromDeg: number;
  durationMs: number;
  match: (x: CubieCoord, y: CubieCoord, z: CubieCoord) => boolean;
}

interface AxisRule {
  axis: 'X' | 'Y' | 'Z';
  /** Clockwise (+1) rotation angle in CSS 3D right-handed screen space (+X right, +Y down, +Z front). */
  cwDeg: 90 | -90;
  match: (x: CubieCoord, y: CubieCoord, z: CubieCoord) => boolean;
}

const MOVE_AXIS_RULES: Record<BaseMove, AxisRule> = {
  R: { axis: 'X', cwDeg: 90, match: (x) => x === 1 },
  L: { axis: 'X', cwDeg: -90, match: (x) => x === -1 },
  M: { axis: 'X', cwDeg: -90, match: (x) => x === 0 },
  r: { axis: 'X', cwDeg: 90, match: (x) => x >= 0 },
  l: { axis: 'X', cwDeg: -90, match: (x) => x <= 0 },
  x: { axis: 'X', cwDeg: 90, match: () => true },

  U: { axis: 'Y', cwDeg: -90, match: (_x, y) => y === -1 },
  D: { axis: 'Y', cwDeg: 90, match: (_x, y) => y === 1 },
  E: { axis: 'Y', cwDeg: 90, match: (_x, y) => y === 0 },
  u: { axis: 'Y', cwDeg: -90, match: (_x, y) => y <= 0 },
  d: { axis: 'Y', cwDeg: 90, match: (_x, y) => y >= 0 },
  y: { axis: 'Y', cwDeg: -90, match: () => true },

  F: { axis: 'Z', cwDeg: 90, match: (_x, _y, z) => z === 1 },
  B: { axis: 'Z', cwDeg: -90, match: (_x, _y, z) => z === -1 },
  S: { axis: 'Z', cwDeg: 90, match: (_x, _y, z) => z === 0 },
  f: { axis: 'Z', cwDeg: 90, match: (_x, _y, z) => z >= 0 },
  b: { axis: 'Z', cwDeg: -90, match: (_x, _y, z) => z <= 0 },
  z: { axis: 'Z', cwDeg: 90, match: () => true },
};

const INFER_CANDIDATES: readonly string[] = [
  'U', "U'", 'U2',
  'R', "R'", 'R2',
  'F', "F'", 'F2',
  'D', "D'", 'D2',
  'L', "L'", 'L2',
  'B', "B'", 'B2',
  'u', "u'", 'r', "r'", 'f', "f'", 'd', "d'", 'l', "l'", 'b', "b'",
  'M', "M'", 'E', "E'", 'S', "S'",
];

/**
 * Resolves the 3D turning axis, inverse starting angle, duration, and cubie predicate
 * for any WCA/SiGN move so the newly committed post-move state animates smoothly from
 * its exact pre-move orientation into `0deg` with zero flicker.
 */
export function getLayerTurnSpec(move: string): LayerTurnSpec | null {
  const token = parseAlg(move)[0];
  if (!token) return null;
  const rule = MOVE_AXIS_RULES[token.base];
  if (!rule) return null;

  const fromDeg =
    token.amount === 1
      ? -rule.cwDeg
      : token.amount === 3
        ? rule.cwDeg
        : -rule.cwDeg * 2;

  return {
    move: move.trim(),
    axis: rule.axis,
    fromDeg,
    durationMs: token.amount === 2 ? 210 : 155,
    match: rule.match,
  };
}

/**
 * Infers a single move that transforms `prevFacelets` -> `nextFacelets`.
 * Returns null if the states are identical or differ by a multi-move jump (scramble/reset).
 */
export function inferSingleMove(prevFacelets: string, nextFacelets: string): string | null {
  if (
    prevFacelets === nextFacelets ||
    prevFacelets.length !== 54 ||
    nextFacelets.length !== 54
  ) {
    return null;
  }
  for (const candidate of INFER_CANDIDATES) {
    if (applyMove(prevFacelets, candidate) === nextFacelets) {
      return candidate;
    }
  }
  return null;
}
