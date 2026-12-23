import { formatAlg, parseAlg, simplifyAlg } from './alg';
import {
  ensureCubingSearchConfigured,
  generateFallbackScramble,
  generateScramble333,
} from './scramble';
import { type FaceChar } from './state';

export type CfopScramblePreset =
  | 'wca'
  | 'cross_solved'
  | 'easy_cross'
  | 'easy_xcross'
  | 'last_slot_ll'
  | 'zbls'
  | 'wvls'
  | 'vls'
  | 'last_layer'
  | 'oll'
  | 'pll'
  | 'zbll'
  | 'coll'
  | 'ell'
  | '2gll';

export type CfopScrambleGroup = 'wca' | 'f2l' | 'll';

export interface CfopScramblePresetMeta {
  id: CfopScramblePreset;
  label: string;
  shortLabel: string;
  description: string;
  group: CfopScrambleGroup;
}

export const CFOP_SCRAMBLE_GROUPS: readonly { id: CfopScrambleGroup; label: string }[] = [
  { id: 'wca', label: 'Chuẩn WCA' },
  { id: 'f2l', label: 'Cross & F2L' },
  { id: 'll', label: 'Last Layer' },
];

export const CFOP_SCRAMBLE_PRESETS: readonly CfopScramblePresetMeta[] = [
  {
    id: 'wca',
    label: 'WCA',
    shortLabel: 'WCA',
    description: '3x3x3 Random State chuẩn WCA',
    group: 'wca',
  },
  {
    id: 'cross_solved',
    label: 'Cross solved',
    shortLabel: 'Cross solved',
    description: 'Cross đã giải sẵn, luyện F2L + LL',
    group: 'f2l',
  },
  {
    id: 'easy_cross',
    label: 'Easy Cross',
    shortLabel: 'Easy Cross',
    description: 'Cross dễ giải trong 2–3 bước',
    group: 'f2l',
  },
  {
    id: 'easy_xcross',
    label: 'Easy X-Cross',
    shortLabel: 'Easy X-Cross',
    description: 'X-Cross dễ giải trong 2–3 bước',
    group: 'f2l',
  },
  {
    id: 'last_slot_ll',
    label: 'Last Slot + LL',
    shortLabel: 'LS + LL',
    description: '3 cặp F2L xong, luyện slot cuối + LL',
    group: 'f2l',
  },
  {
    id: 'zbls',
    label: 'ZBLS',
    shortLabel: 'ZBLS',
    description: 'Slot cuối + định hướng cạnh LL',
    group: 'f2l',
  },
  {
    id: 'wvls',
    label: 'WVLS',
    shortLabel: 'WVLS',
    description: 'Cặp cuối ghép sẵn + EO xong (Winter Variation)',
    group: 'f2l',
  },
  {
    id: 'vls',
    label: 'VLS',
    shortLabel: 'VLS',
    description: 'Cặp cuối ghép sẵn + toàn bộ LL',
    group: 'f2l',
  },
  {
    id: 'last_layer',
    label: 'Last Layer',
    shortLabel: 'Last Layer',
    description: 'F2L đã giải, luyện OLL + PLL',
    group: 'll',
  },
  {
    id: 'oll',
    label: 'OLL',
    shortLabel: 'OLL',
    description: 'F2L đã giải, luyện OLL',
    group: 'll',
  },
  {
    id: 'pll',
    label: 'PLL',
    shortLabel: 'PLL',
    description: 'F2L + OLL đã giải, luyện PLL',
    group: 'll',
  },
  {
    id: 'zbll',
    label: 'ZBLL',
    shortLabel: 'ZBLL',
    description: 'F2L + dấu cộng LL đã định hướng',
    group: 'll',
  },
  {
    id: 'coll',
    label: 'COLL',
    shortLabel: 'COLL',
    description: 'F2L + EO xong, định hướng & hoán vị góc LL',
    group: 'll',
  },
  {
    id: 'ell',
    label: 'ELL',
    shortLabel: 'ELL',
    description: '4 góc LL xong, chỉ còn 4 cạnh LL',
    group: 'll',
  },
  {
    id: '2gll',
    label: '2GLL',
    shortLabel: '2GLL',
    description: 'Góc LL đúng vị trí, giải LL 2-gen',
    group: 'll',
  },
];

export const CFOP_SCRAMBLE_PRESET_MAP: ReadonlyMap<CfopScramblePreset, CfopScramblePresetMeta> =
  new Map(CFOP_SCRAMBLE_PRESETS.map((p) => [p.id, p]));

export function getCfopScramblePresetMeta(
  preset?: CfopScramblePreset,
): CfopScramblePresetMeta {
  return CFOP_SCRAMBLE_PRESET_MAP.get(preset ?? 'wca') ?? CFOP_SCRAMBLE_PRESETS[0]!;
}

// Rigid cube rotations mapping canonical D-cross / U-LL scramble into the desired physical cross face
// (on WCA / GAN i4: U = White, D = Yellow, F = Green, B = Blue, R = Red, L = Orange).
const ORIENT_FROM_D_CROSS: Record<FaceChar, Record<FaceChar, FaceChar>> = {
  D: { U: 'U', D: 'D', F: 'F', B: 'B', R: 'R', L: 'L' }, // Yellow cross on D (identity)
  U: { U: 'D', D: 'U', F: 'F', B: 'B', R: 'L', L: 'R' }, // White cross on U (z2)
  F: { D: 'F', U: 'B', F: 'U', B: 'D', R: 'R', L: 'L' }, // Green cross on F (x)
  B: { D: 'B', U: 'F', F: 'D', B: 'U', R: 'R', L: 'L' }, // Blue cross on B (x')
  R: { D: 'R', U: 'L', R: 'U', L: 'D', F: 'F', B: 'B' }, // Red cross on R (z')
  L: { D: 'L', U: 'R', R: 'D', L: 'U', F: 'F', B: 'B' }, // Orange cross on L (z)
};

function remapAlgFromDCross(algStr: string, crossFace: FaceChar): string {
  const tokens = parseAlg(algStr);
  if (crossFace === 'D') return formatAlg(simplifyAlg(tokens));
  const map = ORIENT_FROM_D_CROSS[crossFace];
  const mapped = tokens.map((t) => {
    const face = map[t.base as FaceChar];
    return face ? { base: face, amount: t.amount } : t;
  });
  return formatAlg(simplifyAlg(mapped));
}

function permutationParity(perm: readonly number[]): number {
  const visited = new Uint8Array(perm.length);
  let parity = 0;
  for (let i = 0; i < perm.length; i++) {
    if (visited[i]) continue;
    let cycleLen = 0;
    let curr = i;
    while (!visited[curr]) {
      visited[curr] = 1;
      curr = perm[curr]!;
      cycleLen++;
    }
    if (cycleLen > 1) parity ^= (cycleLen - 1) & 1;
  }
  return parity;
}

function shuffleSubset(
  indices: readonly number[],
  size: number,
  rng: () => number,
): number[] {
  const arr = Array.from({ length: size }, (_, i) => i);
  const pool = [...indices];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = tmp;
  }
  for (let i = 0; i < indices.length; i++) {
    arr[indices[i]!] = pool[i]!;
  }
  return arr;
}

function randomOrientations(
  indices: readonly number[],
  size: number,
  mod: 2 | 3,
  rng: () => number,
): number[] {
  const ori = new Array<number>(size).fill(0);
  if (indices.length <= 1) return ori;
  let sum = 0;
  for (let i = 0; i < indices.length - 1; i++) {
    const val = Math.floor(rng() * mod);
    ori[indices[i]!] = val;
    sum += val;
  }
  ori[indices[indices.length - 1]!] = (mod - (sum % mod)) % mod;
  return ori;
}

function swapIndices(arr: number[], a: number, b: number): void {
  const tmp = arr[a]!;
  arr[a] = arr[b]!;
  arr[b] = tmp;
}

function isIdenticalArray(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function isSolvedModuloU(edgePieces: readonly number[], cornerPieces: readonly number[]): boolean {
  for (let shift = 0; shift < 4; shift++) {
    const edgesMatch =
      edgePieces[0] === shift % 4 &&
      edgePieces[1] === (1 + shift) % 4 &&
      edgePieces[2] === (2 + shift) % 4 &&
      edgePieces[3] === (3 + shift) % 4;
    const cornersMatch =
      cornerPieces[0] === shift % 4 &&
      cornerPieces[1] === (1 + shift) % 4 &&
      cornerPieces[2] === (2 + shift) % 4 &&
      cornerPieces[3] === (3 + shift) % 4;
    if (edgesMatch && cornersMatch) return true;
  }
  return false;
}

const U_EDGES = [0, 1, 2, 3] as const;
const U_CORNERS = [0, 1, 2, 3] as const;
const ALL_EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
const ALL_CORNERS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const NON_CROSS_EDGES = [0, 1, 2, 3, 8, 9, 10, 11] as const;
const LAST_SLOT_EDGES = [0, 1, 2, 3, 8] as const;
const LAST_SLOT_CORNERS = [0, 1, 2, 3, 4] as const;

// The 4 F2L slots as [edgeIdx, cornerIdx] in cubing.js 3x3x3 KPattern indices
const F2L_SLOTS_KPATTERN: readonly (readonly [number, number])[] = [
  [8, 4], // FR
  [9, 5], // FL
  [10, 7], // BR
  [11, 6], // BL
];

const CROSS_DISTURBING_FACES: readonly FaceChar[] = ['R', 'L', 'F', 'B', 'D'];
const SUFFIXES = ['', "'", '2'] as const;

function pickCrossDisturbingMoves(count: number, rng: () => number): string {
  const moves: string[] = [];
  let prevFace: FaceChar | null = null;
  for (let i = 0; i < count; i++) {
    // First and last moves must touch D-cross edges (never pure U) so Cross genuinely takes 2-3 moves
    const mustTouchCross = i === 0 || i === count - 1;
    const pool: readonly FaceChar[] = mustTouchCross
      ? CROSS_DISTURBING_FACES
      : ['U', 'R', 'L', 'F', 'B', 'D'];
    let face = pool[Math.floor(rng() * pool.length)]!;
    while (face === prevFace) {
      face = pool[Math.floor(rng() * pool.length)]!;
    }
    const suffix = SUFFIXES[Math.floor(rng() * SUFFIXES.length)]!;
    moves.push(`${face}${suffix}`);
    prevFace = face;
  }
  return moves.join(' ');
}

interface BuiltPatternSpec {
  edgePieces: number[];
  edgeOri: number[];
  cornerPieces: number[];
  cornerOri: number[];
  postAlg?: string;
}

function buildPatternSpecForPreset(
  preset: CfopScramblePreset,
  rng: () => number,
): BuiltPatternSpec {
  const identityEdges = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const zeroEdges = new Array<number>(12).fill(0);
  const identityCorners = [0, 1, 2, 3, 4, 5, 6, 7];
  const zeroCorners = new Array<number>(8).fill(0);

  const makePermPair = (
    edgeSubset: readonly number[],
    cornerSubset: readonly number[],
  ): { edgePieces: number[]; cornerPieces: number[] } => {
    const edgePieces = shuffleSubset(edgeSubset, 12, rng);
    const cornerPieces = shuffleSubset(cornerSubset, 8, rng);
    if (permutationParity(edgePieces) !== permutationParity(cornerPieces)) {
      if (edgeSubset.length >= 2) {
        swapIndices(edgePieces, edgeSubset[0]!, edgeSubset[1]!);
      } else if (cornerSubset.length >= 2) {
        swapIndices(cornerPieces, cornerSubset[0]!, cornerSubset[1]!);
      }
    }
    return { edgePieces, cornerPieces };
  };

  switch (preset) {
    case 'wca': {
      for (let attempt = 0; attempt < 20; attempt++) {
        const { edgePieces, cornerPieces } = makePermPair(ALL_EDGES, ALL_CORNERS);
        const edgeOri = randomOrientations(ALL_EDGES, 12, 2, rng);
        const cornerOri = randomOrientations(ALL_CORNERS, 8, 3, rng);
        if (
          !isIdenticalArray(edgePieces, identityEdges) ||
          !isIdenticalArray(cornerPieces, identityCorners) ||
          edgeOri.some((v) => v !== 0) ||
          cornerOri.some((v) => v !== 0)
        ) {
          return { edgePieces, edgeOri, cornerPieces, cornerOri };
        }
      }
      return {
        edgePieces: [1, 0, 3, 2, 5, 4, 7, 6, 9, 8, 11, 10],
        edgeOri: [1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0],
        cornerPieces: [1, 0, 3, 2, 5, 4, 7, 6],
        cornerOri: [1, 2, 1, 2, 0, 0, 0, 0],
      };
    }
    case 'cross_solved': {
      const { edgePieces, cornerPieces } = makePermPair(NON_CROSS_EDGES, ALL_CORNERS);
      const edgeOri = randomOrientations(NON_CROSS_EDGES, 12, 2, rng);
      const cornerOri = randomOrientations(ALL_CORNERS, 8, 3, rng);
      return { edgePieces, edgeOri, cornerPieces, cornerOri };
    }

    case 'easy_cross': {
      const { edgePieces, cornerPieces } = makePermPair(NON_CROSS_EDGES, ALL_CORNERS);
      const edgeOri = randomOrientations(NON_CROSS_EDGES, 12, 2, rng);
      const cornerOri = randomOrientations(ALL_CORNERS, 8, 3, rng);
      const moveCount = rng() < 0.5 ? 2 : 3;
      return {
        edgePieces,
        edgeOri,
        cornerPieces,
        cornerOri,
        postAlg: pickCrossDisturbingMoves(moveCount, rng),
      };
    }

    case 'easy_xcross': {
      const [slotEdge, slotCorner] =
        F2L_SLOTS_KPATTERN[Math.floor(rng() * F2L_SLOTS_KPATTERN.length)]!;
      const freeEdges = NON_CROSS_EDGES.filter((e) => e !== slotEdge);
      const freeCorners = ALL_CORNERS.filter((c) => c !== slotCorner);
      const { edgePieces, cornerPieces } = makePermPair(freeEdges, freeCorners);
      const edgeOri = randomOrientations(freeEdges, 12, 2, rng);
      const cornerOri = randomOrientations(freeCorners, 8, 3, rng);
      const moveCount = rng() < 0.5 ? 2 : 3;
      return {
        edgePieces,
        edgeOri,
        cornerPieces,
        cornerOri,
        postAlg: pickCrossDisturbingMoves(moveCount, rng),
      };
    }

    case 'last_slot_ll': {
      for (let attempt = 0; attempt < 20; attempt++) {
        const { edgePieces, cornerPieces } = makePermPair(LAST_SLOT_EDGES, LAST_SLOT_CORNERS);
        const edgeOri = randomOrientations(LAST_SLOT_EDGES, 12, 2, rng);
        const cornerOri = randomOrientations(LAST_SLOT_CORNERS, 8, 3, rng);
        if (
          !isIdenticalArray(edgePieces, identityEdges) ||
          !isIdenticalArray(cornerPieces, identityCorners) ||
          edgeOri.some((v) => v !== 0) ||
          cornerOri.some((v) => v !== 0)
        ) {
          return { edgePieces, edgeOri, cornerPieces, cornerOri };
        }
      }
      return {
        edgePieces: identityEdges,
        edgeOri: zeroEdges,
        cornerPieces: identityCorners,
        cornerOri: zeroCorners,
        postAlg: "R U R' U'",
      };
    }

    case 'zbls': {
      // Paired FR slot pulled into U (via R U R') with at least 2 misoriented LL edges
      for (let attempt = 0; attempt < 20; attempt++) {
        const { edgePieces, cornerPieces } = makePermPair(U_EDGES, U_CORNERS);
        const edgeOri = randomOrientations(U_EDGES, 12, 2, rng);
        const cornerOri = randomOrientations(U_CORNERS, 8, 3, rng);
        if (edgeOri.some((v) => v !== 0)) {
          return { edgePieces, edgeOri, cornerPieces, cornerOri, postAlg: "R U R'" };
        }
      }
      return {
        edgePieces: identityEdges,
        edgeOri: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        cornerPieces: identityCorners,
        cornerOri: zeroCorners,
        postAlg: "R U R'",
      };
    }

    case 'wvls': {
      // Winter Variation: EO already solved on U + FR pair lifted into U ready for R U' R' insert
      for (let attempt = 0; attempt < 20; attempt++) {
        const { edgePieces, cornerPieces } = makePermPair(U_EDGES, U_CORNERS);
        const cornerOri = randomOrientations(U_CORNERS, 8, 3, rng);
        if (cornerOri.some((v) => v !== 0)) {
          return { edgePieces, edgeOri: zeroEdges, cornerPieces, cornerOri, postAlg: "R U R'" };
        }
      }
      return {
        edgePieces: identityEdges,
        edgeOri: zeroEdges,
        cornerPieces: identityCorners,
        cornerOri: [1, 2, 0, 0, 0, 0, 0, 0],
        postAlg: "R U R'",
      };
    }

    case 'vls': {
      // Valk Last Slot: arbitrary LL state + FR pair lifted into U ready for R U' R' insert
      for (let attempt = 0; attempt < 20; attempt++) {
        const { edgePieces, cornerPieces } = makePermPair(U_EDGES, U_CORNERS);
        const edgeOri = randomOrientations(U_EDGES, 12, 2, rng);
        const cornerOri = randomOrientations(U_CORNERS, 8, 3, rng);
        if (edgeOri.some((v) => v !== 0) || cornerOri.some((v) => v !== 0)) {
          return { edgePieces, edgeOri, cornerPieces, cornerOri, postAlg: "R U R'" };
        }
      }
      return {
        edgePieces: identityEdges,
        edgeOri: [1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        cornerPieces: identityCorners,
        cornerOri: [1, 2, 0, 0, 0, 0, 0, 0],
        postAlg: "R U R'",
      };
    }

    case 'last_layer': {
      for (let attempt = 0; attempt < 20; attempt++) {
        const { edgePieces, cornerPieces } = makePermPair(U_EDGES, U_CORNERS);
        const edgeOri = randomOrientations(U_EDGES, 12, 2, rng);
        const cornerOri = randomOrientations(U_CORNERS, 8, 3, rng);
        if (
          edgeOri.some((v) => v !== 0) ||
          cornerOri.some((v) => v !== 0) ||
          !isSolvedModuloU(edgePieces, cornerPieces)
        ) {
          return { edgePieces, edgeOri, cornerPieces, cornerOri };
        }
      }
      return {
        edgePieces: [1, 0, 3, 2, 4, 5, 6, 7, 8, 9, 10, 11],
        edgeOri: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        cornerPieces: identityCorners,
        cornerOri: [1, 2, 0, 0, 0, 0, 0, 0],
      };
    }

    case 'oll': {
      for (let attempt = 0; attempt < 20; attempt++) {
        const { edgePieces, cornerPieces } = makePermPair(U_EDGES, U_CORNERS);
        const edgeOri = randomOrientations(U_EDGES, 12, 2, rng);
        const cornerOri = randomOrientations(U_CORNERS, 8, 3, rng);
        if (edgeOri.some((v) => v !== 0) || cornerOri.some((v) => v !== 0)) {
          return { edgePieces, edgeOri, cornerPieces, cornerOri };
        }
      }
      return {
        edgePieces: identityEdges,
        edgeOri: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        cornerPieces: identityCorners,
        cornerOri: [1, 1, 1, 0, 0, 0, 0, 0],
      };
    }

    case 'pll': {
      for (let attempt = 0; attempt < 24; attempt++) {
        const { edgePieces, cornerPieces } = makePermPair(U_EDGES, U_CORNERS);
        if (!isSolvedModuloU(edgePieces, cornerPieces)) {
          return { edgePieces, edgeOri: zeroEdges, cornerPieces, cornerOri: zeroCorners };
        }
      }
      // Guaranteed T-perm fallback
      return {
        edgePieces: [0, 3, 2, 1, 4, 5, 6, 7, 8, 9, 10, 11],
        edgeOri: zeroEdges,
        cornerPieces: [1, 0, 2, 3, 4, 5, 6, 7],
        cornerOri: zeroCorners,
      };
    }

    case 'zbll': {
      for (let attempt = 0; attempt < 24; attempt++) {
        const { edgePieces, cornerPieces } = makePermPair(U_EDGES, U_CORNERS);
        const cornerOri = randomOrientations(U_CORNERS, 8, 3, rng);
        if (cornerOri.some((v) => v !== 0) || !isSolvedModuloU(edgePieces, cornerPieces)) {
          return { edgePieces, edgeOri: zeroEdges, cornerPieces, cornerOri };
        }
      }
      return {
        edgePieces: [0, 3, 2, 1, 4, 5, 6, 7, 8, 9, 10, 11],
        edgeOri: zeroEdges,
        cornerPieces: [1, 0, 2, 3, 4, 5, 6, 7],
        cornerOri: [1, 2, 0, 0, 0, 0, 0, 0],
      };
    }

    case 'coll': {
      for (let attempt = 0; attempt < 24; attempt++) {
        const { edgePieces, cornerPieces } = makePermPair(U_EDGES, U_CORNERS);
        const cornerOri = randomOrientations(U_CORNERS, 8, 3, rng);
        if (cornerOri.some((v) => v !== 0)) {
          return { edgePieces, edgeOri: zeroEdges, cornerPieces, cornerOri };
        }
      }
      return {
        edgePieces: identityEdges,
        edgeOri: zeroEdges,
        cornerPieces: identityCorners,
        cornerOri: [1, 1, 1, 0, 0, 0, 0, 0],
      };
    }

    case 'ell': {
      // 4 U-corners solved (modulo U AUF), 4 U-edges even permutation + valid EO
      const aufShifts = ['', 'U', 'U2', "U'"] as const;
      for (let attempt = 0; attempt < 24; attempt++) {
        const edgePieces = shuffleSubset(U_EDGES, 12, rng);
        if (permutationParity(edgePieces) !== 0) {
          swapIndices(edgePieces, 0, 1);
        }
        const edgeOri = randomOrientations(U_EDGES, 12, 2, rng);
        if (!isIdenticalArray(edgePieces, identityEdges) || edgeOri.some((v) => v !== 0)) {
          const auf = aufShifts[Math.floor(rng() * aufShifts.length)]!;
          return {
            edgePieces,
            edgeOri,
            cornerPieces: identityCorners,
            cornerOri: zeroCorners,
            postAlg: auf || undefined,
          };
        }
      }
      return {
        edgePieces: [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11],
        edgeOri: [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        cornerPieces: identityCorners,
        cornerOri: zeroCorners,
      };
    }

    case '2gll': {
      // 2-gen LL: U-edges oriented (EO=0), U-corners in cyclic-solved permutation (0..3 shifted)
      for (let attempt = 0; attempt < 24; attempt++) {
        const shift = Math.floor(rng() * 4);
        const cornerPieces = [
          shift % 4,
          (1 + shift) % 4,
          (2 + shift) % 4,
          (3 + shift) % 4,
          4,
          5,
          6,
          7,
        ];
        const cornerParity = permutationParity(cornerPieces);
        const edgePieces = shuffleSubset(U_EDGES, 12, rng);
        if (permutationParity(edgePieces) !== cornerParity) {
          swapIndices(edgePieces, 0, 1);
        }
        const cornerOri = randomOrientations(U_CORNERS, 8, 3, rng);
        if (cornerOri.some((v) => v !== 0) || !isSolvedModuloU(edgePieces, cornerPieces)) {
          return { edgePieces, edgeOri: zeroEdges, cornerPieces, cornerOri };
        }
      }
      return {
        edgePieces: [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11],
        edgeOri: zeroEdges,
        cornerPieces: identityCorners,
        cornerOri: [1, 1, 1, 0, 0, 0, 0, 0],
      };
    }
  }
}

export interface CfopScrambleOptions {
  preset: CfopScramblePreset;
  crossColorMode?: 'white' | 'dual' | 'neutral';
  preferRandomState?: boolean;
  rng?: () => number;
}

function pickCrossFace(
  mode: 'white' | 'dual' | 'neutral',
  rng: () => number,
): FaceChar {
  if (mode === 'white') return 'U'; // Standard WCA/GAN i4: White is on U while scrambling
  if (mode === 'dual') return rng() < 0.5 ? 'U' : 'D';
  const all: readonly FaceChar[] = ['U', 'D', 'F', 'B', 'R', 'L'];
  return all[Math.floor(rng() * all.length)]!;
}

let cachedKpuzzlePromise: Promise<import('cubing/kpuzzle').KPuzzle> | null = null;

async function get333Kpuzzle(): Promise<import('cubing/kpuzzle').KPuzzle> {
  if (!cachedKpuzzlePromise) {
    cachedKpuzzlePromise = import('cubing/puzzles').then(({ cube3x3x3 }) => cube3x3x3.kpuzzle());
  }
  return cachedKpuzzlePromise;
}

/**
 * Generates a true random-state optimal Kociemba scramble for ANY of the 15 CFOP presets
 * (WCA, Cross solved, Easy Cross, Easy X-Cross, Last Slot + LL, ZBLS, WVLS, VLS,
 * Last Layer, OLL, PLL, ZBLL, COLL, ELL, 2GLL), automatically oriented to the user's
 * crossColorMode (default White cross on U in WCA/GAN i4 orientation so flipping to solve
 * places White Cross on bottom and Yellow Last Layer on top!).
 */
export async function generateCfopScramble(options: CfopScrambleOptions): Promise<string> {
  const {
    preset,
    crossColorMode = 'white',
    preferRandomState = true,
    rng,
  } = options;

  const activeRng = rng ?? Math.random;

  // When no custom/seeded RNG is provided for WCA, use cubing/scramble directly.
  // When a deterministic seeded `rng` IS provided, solve a seeded valid random 3x3x3
  // KPattern via Kociemba so WCA scrambles are both random-state AND 100% reproducible!
  if (preset === 'wca' && !rng) {
    return generateScramble333({ preferRandomState, rng: activeRng });
  }

  const crossFace = preset === 'wca' ? 'D' : pickCrossFace(crossColorMode, activeRng);

  if (preferRandomState) {
    try {
      await ensureCubingSearchConfigured();
      const [kpuzzle, { KPattern }, { experimentalSolve3x3x3IgnoringCenters }] = await Promise.all([
        get333Kpuzzle(),
        import('cubing/kpuzzle'),
        import('cubing/search'),
      ]);

      const def = kpuzzle.defaultPattern();
      const spec = buildPatternSpecForPreset(preset, activeRng);

      let pattern = new KPattern(kpuzzle, {
        EDGES: { pieces: spec.edgePieces, orientation: spec.edgeOri },
        CORNERS: { pieces: spec.cornerPieces, orientation: spec.cornerOri },
        CENTERS: def.patternData.CENTERS!,
      });

      if (spec.postAlg) {
        pattern = pattern.applyAlg(spec.postAlg);
      }

      const solution = await experimentalSolve3x3x3IgnoringCenters(pattern);
      const canonicalScramble = solution.invert().toString().trim();
      if (canonicalScramble.length > 0) {
        return remapAlgFromDCross(canonicalScramble, crossFace);
      }
    } catch {
      // Graceful fallback if solver fails to initialize
    }
  }

  return generateFallbackScramble(preset === 'wca' ? 20 : 18, activeRng);
}
