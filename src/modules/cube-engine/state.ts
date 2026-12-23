export type FaceChar = 'U' | 'R' | 'F' | 'D' | 'L' | 'B';

export type BaseMove =
  | 'U'
  | 'R'
  | 'F'
  | 'D'
  | 'L'
  | 'B'
  | 'u'
  | 'r'
  | 'f'
  | 'd'
  | 'l'
  | 'b'
  | 'M'
  | 'E'
  | 'S'
  | 'x'
  | 'y'
  | 'z';

export const SOLVED_FACELETS =
  'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

type Permutation = readonly number[];

function buildCyclePerm(cycles: readonly (readonly [number, number, number, number])[]): number[] {
  const perm = Array.from({ length: 54 }, (_, i) => i);
  for (const [a, b, c, d] of cycles) {
    // a -> b -> c -> d -> a means next[b] = prev[a], etc.
    perm[b] = a;
    perm[c] = b;
    perm[d] = c;
    perm[a] = d;
  }
  return perm;
}

function faceCycles(offset: number): [number, number, number, number][] {
  return [
    [offset + 0, offset + 2, offset + 8, offset + 6],
    [offset + 1, offset + 5, offset + 7, offset + 3],
  ];
}

function composePerms(...perms: readonly Permutation[]): number[] {
  let acc = Array.from({ length: 54 }, (_, i) => i);
  for (const p of perms) {
    const next = new Array<number>(54);
    for (let i = 0; i < 54; i++) {
      const src = p[i]!;
      next[i] = acc[src]!;
    }
    acc = next;
  }
  return acc;
}

function invertPerm(p: Permutation): number[] {
  const inv = new Array<number>(54);
  for (let i = 0; i < 54; i++) {
    inv[p[i]!] = i;
  }
  return inv;
}

const PERM_U = buildCyclePerm([
  ...faceCycles(0),
  [18, 36, 45, 9],
  [19, 37, 46, 10],
  [20, 38, 47, 11],
]);

const PERM_R = buildCyclePerm([
  ...faceCycles(9),
  [20, 2, 51, 29],
  [23, 5, 48, 32],
  [26, 8, 45, 35],
]);

const PERM_F = buildCyclePerm([
  ...faceCycles(18),
  [6, 9, 29, 44],
  [7, 12, 28, 41],
  [8, 15, 27, 38],
]);

const PERM_D = buildCyclePerm([
  ...faceCycles(27),
  [24, 15, 51, 42],
  [25, 16, 52, 43],
  [26, 17, 53, 44],
]);

const PERM_L = buildCyclePerm([
  ...faceCycles(36),
  [0, 18, 27, 53],
  [3, 21, 30, 50],
  [6, 24, 33, 47],
]);

const PERM_B = buildCyclePerm([
  ...faceCycles(45),
  [2, 36, 33, 17],
  [1, 39, 34, 14],
  [0, 42, 35, 11],
]);

const PERM_M = buildCyclePerm([
  [1, 19, 28, 52],
  [4, 22, 31, 49],
  [7, 25, 34, 46],
]);

const PERM_E = buildCyclePerm([
  [21, 12, 48, 39],
  [22, 13, 49, 40],
  [23, 14, 50, 41],
]);

const PERM_S = buildCyclePerm([
  [3, 10, 32, 43],
  [4, 13, 31, 40],
  [5, 16, 30, 37],
]);

const BASE_PERMS: Record<BaseMove, Permutation> = {
  U: PERM_U,
  R: PERM_R,
  F: PERM_F,
  D: PERM_D,
  L: PERM_L,
  B: PERM_B,
  M: PERM_M,
  E: PERM_E,
  S: PERM_S,
  u: composePerms(PERM_U, invertPerm(PERM_E)),
  r: composePerms(PERM_R, invertPerm(PERM_M)),
  f: composePerms(PERM_F, PERM_S),
  d: composePerms(PERM_D, PERM_E),
  l: composePerms(PERM_L, PERM_M),
  b: composePerms(PERM_B, invertPerm(PERM_S)),
  x: composePerms(PERM_R, invertPerm(PERM_M), invertPerm(PERM_L)),
  y: composePerms(PERM_U, invertPerm(PERM_E), invertPerm(PERM_D)),
  z: composePerms(PERM_F, PERM_S, invertPerm(PERM_B)),
};

function applyPerm(facelets: string, perm: Permutation): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) {
    out[i] = facelets[perm[i]!]!;
  }
  return out.join('');
}

export function createSolvedState(): string {
  return SOLVED_FACELETS;
}

export function applyBaseMove(facelets: string, move: BaseMove, amount: 1 | 2 | 3 = 1): string {
  const perm = BASE_PERMS[move];
  let current = facelets;
  for (let i = 0; i < amount; i++) {
    current = applyPerm(current, perm);
  }
  return current;
}

export function parseSingleMoveToken(raw: string): { base: BaseMove; amount: 1 | 2 | 3 } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^([URFDLB]w?|[urfdlbMESxyz])([2']|2')?$/.exec(trimmed);
  if (!match) return null;

  const facePart = match[1]!;
  const suffix = match[2] ?? '';

  const base = (
    facePart.length === 2 && facePart.endsWith('w')
      ? facePart[0]!.toLowerCase()
      : facePart
  ) as BaseMove;

  let amount: 1 | 2 | 3 = 1;
  if (suffix === '2' || suffix === "2'") amount = 2;
  else if (suffix === "'") amount = 3;

  return { base, amount };
}

export function applyMove(facelets: string, moveStr: string): string {
  const parsed = parseSingleMoveToken(moveStr);
  if (!parsed) {
    throw new Error(`Invalid cube move: "${moveStr}"`);
  }
  return applyBaseMove(facelets, parsed.base, parsed.amount);
}

export function applyAlg(facelets: string, alg: string): string {
  const cleaned = alg.replace(/[()[\],]/g, ' ').trim();
  if (!cleaned) return facelets;
  let current = facelets;
  for (const part of cleaned.split(/\s+/)) {
    if (!part) continue;
    current = applyMove(current, part);
  }
  return current;
}

export function isSolved(facelets: string): boolean {
  if (facelets.length !== 54) return false;
  for (let face = 0; face < 6; face++) {
    const start = face * 9;
    const center = facelets[start + 4];
    for (let i = 0; i < 9; i++) {
      if (facelets[start + i] !== center) return false;
    }
  }
  return true;
}

/**
 * Rotates the entire cube state using whole-cube rotations (x, y, z)
 * so that center 'U' is on U (index 4) and center 'F' is on F (index 22).
 */
export function getNormalizedFacelets(facelets: string): string {
  let s = facelets;
  // Step 1: bring 'U' center to index 4
  if (s[4] === 'U') {
    // already on U
  } else if (s[22] === 'U') {
    s = applyBaseMove(s, 'x', 1);
  } else if (s[49] === 'U') {
    s = applyBaseMove(s, 'x', 3);
  } else if (s[31] === 'U') {
    s = applyBaseMove(s, 'x', 2);
  } else if (s[40] === 'U') {
    s = applyBaseMove(s, 'z', 1);
  } else if (s[13] === 'U') {
    s = applyBaseMove(s, 'z', 3);
  }

  // Step 2: spin around y so 'F' center is at index 22
  for (let i = 0; i < 4; i++) {
    if (s[22] === 'F') break;
    s = applyBaseMove(s, 'y', 1);
  }

  return s;
}
