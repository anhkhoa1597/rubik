import { parseAlg } from './alg';
import { type FaceChar } from './state';

const OUTER_FACES: readonly FaceChar[] = ['U', 'D', 'R', 'L', 'F', 'B'];
const SUFFIXES = ['', "'", '2'] as const;

const FACE_AXIS: Record<FaceChar, number> = {
  U: 0,
  D: 0,
  R: 1,
  L: 1,
  F: 2,
  B: 2,
};

export function generateFallbackScramble(
  length = 20,
  rng: () => number = Math.random,
): string {
  const moves: string[] = [];
  let prevFace: FaceChar | null = null;
  let prevPrevFace: FaceChar | null = null;

  while (moves.length < length) {
    const face = OUTER_FACES[Math.floor(rng() * OUTER_FACES.length)]!;
    if (face === prevFace) continue;
    // Prevent redundant opposite-axis triplets like R L R or U D U
    if (
      prevFace &&
      prevPrevFace &&
      FACE_AXIS[face] === FACE_AXIS[prevFace] &&
      FACE_AXIS[face] === FACE_AXIS[prevPrevFace]
    ) {
      continue;
    }
    const suffix = SUFFIXES[Math.floor(rng() * SUFFIXES.length)]!;
    moves.push(`${face}${suffix}`);
    prevPrevFace = prevFace;
    prevFace = face;
  }

  return moves.join(' ');
}

export function validateScramble333(scramble: string): boolean {
  try {
    const tokens = parseAlg(scramble);
    if (tokens.length === 0) return false;
    let prev: FaceChar | null = null;
    let prevPrev: FaceChar | null = null;
    for (const token of tokens) {
      if (!(token.base in FACE_AXIS)) return false;
      const face = token.base as FaceChar;
      if (face === prev) return false;
      if (
        prev &&
        prevPrev &&
        FACE_AXIS[face] === FACE_AXIS[prev] &&
        FACE_AXIS[face] === FACE_AXIS[prevPrev]
      ) {
        return false;
      }
      prevPrev = prev;
      prev = face;
    }
    return true;
  } catch {
    return false;
  }
}

export interface ScrambleOptions {
  preferRandomState?: boolean;
  rng?: () => number;
}

let cubingSearchConfigured = false;

export async function ensureCubingSearchConfigured(): Promise<void> {
  if (cubingSearchConfigured || typeof Worker === 'undefined') return;
  cubingSearchConfigured = true;
  try {
    const { setSearchDebug } = await import('cubing/search');
    // Prioritize the hashed Vite/esbuild worker entry URL instead of probing unhashed `./search-worker-entry.js`
    setSearchDebug({
      prioritizeEsbuildWorkaroundForWorkerInstantiation: true,
      showWorkerInstantiationWarnings: false,
    });
  } catch {
    // Ignore if cubing/search cannot be configured in this environment
  }
}

/**
 * Generates an official WCA random-state 3x3x3 scramble via cubing.js Web Worker
 * when running in a browser environment, falling back cleanly to a valid 20-move
 * random-move generator in non-worker environments (e.g. unit tests / offline edge cases).
 */
export async function generateScramble333(options: ScrambleOptions = {}): Promise<string> {
  const { preferRandomState = true, rng = Math.random } = options;
  if (preferRandomState && typeof Worker !== 'undefined') {
    try {
      await ensureCubingSearchConfigured();
      const { randomScrambleForEvent } = await import('cubing/scramble');
      const alg = await randomScrambleForEvent('333');
      const str = alg.toString().trim();
      if (str.length > 0) return str;
    } catch {
      // Fallback safely if worker fails to initialize
    }
  }
  return generateFallbackScramble(20, rng);
}
