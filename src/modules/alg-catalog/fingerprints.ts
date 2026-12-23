import {
  getNormalizedFacelets,
  type SlotDirection,
} from '../cube-engine';

const U_LAYER_SIDE_INDICES = [18, 19, 20, 9, 10, 11, 45, 46, 47, 36, 37, 38] as const;

// 8 corners as [U/D sticker, CW1, CW2]
const CORNER_TRIPLETS: readonly (readonly [number, number, number])[] = [
  [8, 9, 20],   // UFR
  [6, 18, 38],  // UFL
  [0, 36, 47],  // UBL
  [2, 45, 11],  // UBR
  [29, 26, 15], // DFR
  [27, 44, 24], // DFL
  [33, 53, 42], // DBL
  [35, 17, 51], // DBR
];

// 12 edges as [primary, secondary]
const EDGE_PAIRS: readonly (readonly [number, number])[] = [
  [7, 19],  // UF
  [5, 10],  // UR
  [1, 46],  // UB
  [3, 37],  // UL
  [23, 12], // FR
  [21, 41], // FL
  [48, 14], // BR
  [50, 39], // BL
  [28, 25], // DF
  [32, 16], // DR
  [34, 52], // DB
  [30, 43], // DL
];

/**
 * 21-bit binary OLL orientation mask for U layer (U0..8 + 12 U-side stickers).
 * Uniquely identifies OLL case AND exact horizontal viewing angle (0/90/180/270).
 */
export function getOllMask(rawFacelets: string): string {
  const f = getNormalizedFacelets(rawFacelets);
  const uColor = f[4]!;
  let mask = '';
  for (let i = 0; i < 9; i++) {
    mask += f[i] === uColor ? '1' : '0';
  }
  for (const idx of U_LAYER_SIDE_INDICES) {
    mask += f[idx] === uColor ? '1' : '0';
  }
  return mask;
}

/**
 * 12-char relative color signature of the U-layer side stickers.
 * Invariant to post-AUF (cyclic shift of U colors) while distinguishing
 * the 4 horizontal viewing angles (0/90/180/270) of non-symmetric PLLs.
 */
export function getPllAngleSignature(rawFacelets: string): string {
  const f = getNormalizedFacelets(rawFacelets);
  const colorOrder: Record<string, number> = {
    [f[22]!]: 0, // F
    [f[13]!]: 1, // R
    [f[49]!]: 2, // B
    [f[40]!]: 3, // L
  };
  const firstColor = colorOrder[f[U_LAYER_SIDE_INDICES[0]]!] ?? 0;
  let sig = '';
  for (const idx of U_LAYER_SIDE_INDICES) {
    const val = colorOrder[f[idx]!] ?? 0;
    const rel = (val - firstColor + 4) % 4;
    sig += String(rel);
  }
  return sig;
}

/**
 * Combined OLL mask + PLL relative side signature for ZBLL / OLLCP / COLL identification.
 */
export function getLastLayerSignature(rawFacelets: string): string {
  return `${getOllMask(rawFacelets)}:${getPllAngleSignature(rawFacelets)}`;
}

/**
 * Slot-isolated F2L / AF2L fingerprint tracking only the target slot's corner & edge piece.
 * Independent of the other 3 F2L slots and U-layer state, so it matches reliably mid-solve!
 */
export function getF2lSlotSignature(rawFacelets: string, slot: SlotDirection): string {
  const f = getNormalizedFacelets(rawFacelets);
  const dColor = f[31]!;
  const sideMap: Record<SlotDirection, readonly [string, string]> = {
    FR: [f[22]!, f[13]!], // F, R
    FL: [f[22]!, f[40]!], // F, L
    BR: [f[49]!, f[13]!], // B, R
    BL: [f[49]!, f[40]!], // B, L
  };
  const [s1, s2] = sideMap[slot];
  const cornerTarget = new Set([dColor, s1, s2]);
  const edgeTarget = new Set([s1, s2]);

  let cornerSig = 'none';
  for (let pos = 0; pos < CORNER_TRIPLETS.length; pos++) {
    const [a, b, c] = CORNER_TRIPLETS[pos]!;
    const ca = f[a]!;
    const cb = f[b]!;
    const cc = f[c]!;
    if (cornerTarget.has(ca) && cornerTarget.has(cb) && cornerTarget.has(cc)) {
      const ori = ca === dColor ? 0 : cb === dColor ? 1 : 2;
      cornerSig = `${pos}:${ori}`;
      break;
    }
  }

  let edgeSig = 'none';
  for (let pos = 0; pos < EDGE_PAIRS.length; pos++) {
    const [a, b] = EDGE_PAIRS[pos]!;
    const ea = f[a]!;
    const eb = f[b]!;
    if (edgeTarget.has(ea) && edgeTarget.has(eb)) {
      const ori = ea === s1 ? 0 : 1;
      edgeSig = `${pos}:${ori}`;
      break;
    }
  }

  return `${slot}|C${cornerSig}|E${edgeSig}`;
}

/**
 * Checks whether a given F2L slot (corner + edge) is solved relative to D and adjacent side centers.
 */
export function isF2lSlotSolved(rawFacelets: string, slot: SlotDirection): boolean {
  const f = getNormalizedFacelets(rawFacelets);
  const d = f[31]!;
  const F = f[22]!;
  const R = f[13]!;
  const B = f[49]!;
  const L = f[40]!;

  switch (slot) {
    case 'FR':
      return f[29] === d && f[26] === F && f[15] === R && f[23] === F && f[12] === R;
    case 'FL':
      return f[27] === d && f[24] === F && f[44] === L && f[21] === F && f[41] === L;
    case 'BR':
      return f[35] === d && f[51] === B && f[17] === R && f[48] === B && f[14] === R;
    case 'BL':
      return f[33] === d && f[53] === B && f[42] === L && f[50] === B && f[39] === L;
  }
}

export function isCrossSolvedOnD(rawFacelets: string): boolean {
  const f = getNormalizedFacelets(rawFacelets);
  const d = f[31]!;
  return (
    f[28] === d &&
    f[25] === f[22] &&
    f[32] === d &&
    f[16] === f[13] &&
    f[34] === d &&
    f[52] === f[49] &&
    f[30] === d &&
    f[43] === f[40]
  );
}

export function isOllSolvedOnU(rawFacelets: string): boolean {
  const f = getNormalizedFacelets(rawFacelets);
  const u = f[4]!;
  for (let i = 0; i < 9; i++) {
    if (f[i] !== u) return false;
  }
  return true;
}

export function isLastLayerSolvedModuloAuf(rawFacelets: string): boolean {
  const f = getNormalizedFacelets(rawFacelets);
  if (!isOllSolvedOnU(f)) return false;
  // Each of the 4 U-layer side triplets must be monochromatic (bar of 3 same-colored stickers)
  return (
    f[18] === f[19] &&
    f[19] === f[20] &&
    f[9] === f[10] &&
    f[10] === f[11] &&
    f[45] === f[46] &&
    f[46] === f[47] &&
    f[36] === f[37] &&
    f[37] === f[38]
  );
}
