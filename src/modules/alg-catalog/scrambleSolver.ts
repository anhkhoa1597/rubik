import {
  SOLVED_FACELETS,
  applyAlg,
  expandToPhysicalOuterMoves,
  formatAlg,
  getNormalizedFacelets,
  invertAlg,
  parseAlg,
  simplifyAlg,
  stripAuf,
  type FaceChar,
  type MoveToken,
} from '../cube-engine';

const AXIS: Record<FaceChar, 0 | 1 | 2> = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
const ORDER: Record<FaceChar, 0 | 1> = { U: 0, D: 1, R: 0, L: 1, F: 0, B: 1 };
const PROBE_PREFIXES = ['F', "F'", 'B', "B'", 'L', "L'", 'D', "D'", 'U', "U'", 'R', "R'"] as const;

function simplifyCanonicalOuter(algStr: string): string {
  let arr = parseAlg(algStr).map((t) => ({
    base: t.base as FaceChar,
    amount: t.amount,
  }));
  let changed = true;
  while (changed) {
    changed = false;
    const out: { base: FaceChar; amount: 1 | 2 | 3 }[] = [];
    let i = 0;
    while (i < arr.length) {
      const ax = AXIS[arr[i]!.base];
      let j = i;
      while (j < arr.length && AXIS[arr[j]!.base] === ax) j++;
      const sums: Partial<Record<FaceChar, number>> = {};
      for (let k = i; k < j; k++) {
        const b = arr[k]!.base;
        sums[b] = ((sums[b] ?? 0) + arr[k]!.amount) % 4;
      }
      const faces = (Object.keys(sums) as FaceChar[])
        .filter((f) => (sums[f] ?? 0) !== 0)
        .sort((a, b) => ORDER[a] - ORDER[b]);
      if (faces.length !== j - i) {
        changed = true;
      } else {
        for (let k = 0; k < faces.length; k++) {
          if (arr[i + k]!.base !== faces[k] || arr[i + k]!.amount !== sums[faces[k]!]) {
            changed = true;
            break;
          }
        }
      }
      for (const f of faces) {
        out.push({ base: f, amount: sums[f]! as 1 | 2 | 3 });
      }
      i = j;
    }
    arr = out;
  }
  return formatAlg(arr as MoveToken[]);
}

/**
 * Computes up to `count` independent, non-spoiling, pure outer-face (`U/R/F/D/L/B`)
 * exact-state setup scrambles for any arbitrary user-entered algorithm via the
 * lazy-loaded Kociemba solver in `cubing/search`.
 *
 * Returns an empty array if the solver is unavailable (e.g. restricted environment),
 * allowing callers to fall back cleanly.
 */
export async function computeNonSpoilingScrambles(
  algMoves: string,
  count = 3,
): Promise<string[]> {
  try {
    const invExpanded = expandToPhysicalOuterMoves(formatAlg(invertAlg(algMoves)));
    const invCanonical = simplifyCanonicalOuter(invExpanded);
    if (!invCanonical) return [];

    const invStripped = formatAlg(stripAuf(parseAlg(invCanonical)));
    const forwardOuter = simplifyCanonicalOuter(formatAlg(invertAlg(invCanonical)));
    const targetNorm = getNormalizedFacelets(applyAlg(SOLVED_FACELETS, invCanonical));

    const [{ puzzles }, { experimentalSolve3x3x3IgnoringCenters }] = await Promise.all([
      import('cubing/puzzles'),
      import('cubing/search'),
    ]);
    const puzzle = puzzles['3x3x3'];
    if (!puzzle) return [];
    const kpuzzle = await puzzle.kpuzzle();
    const solved = kpuzzle.defaultPattern();

    const accepted: string[] = [];
    const seenStripped = new Set<string>([invStripped]);

    const tryCandidate = (raw: string) => {
      try {
        const clean = simplifyCanonicalOuter(
          formatAlg(simplifyAlg(parseAlg(raw.replace(/2'/g, '2')))),
        );
        if (!clean || clean === invCanonical || clean.includes(invCanonical)) return;
        const stripped = formatAlg(stripAuf(parseAlg(clean)));
        if (!stripped || seenStripped.has(stripped)) return;
        if (getNormalizedFacelets(applyAlg(SOLVED_FACELETS, clean)) !== targetNorm) return;
        seenStripped.add(stripped);
        accepted.push(clean);
      } catch {
        // Ignore unparseable candidate
      }
    };

    const direct = (
      await experimentalSolve3x3x3IgnoringCenters(solved.applyAlg(forwardOuter))
    ).toString();
    tryCandidate(direct);

    for (const p of PROBE_PREFIXES) {
      if (accepted.length >= count) break;
      const r = (
        await experimentalSolve3x3x3IgnoringCenters(solved.applyAlg(`${forwardOuter} ${p}`))
      ).toString();
      tryCandidate(`${p} ${r}`);
    }

    return accepted.slice(0, count);
  } catch {
    return [];
  }
}
