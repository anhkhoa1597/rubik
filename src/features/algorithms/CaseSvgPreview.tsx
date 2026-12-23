import { useMemo } from 'react';
import {
  SOLVED_FACELETS,
  applyAlg,
  getNormalizedFacelets,
  type DirectionId,
  type SlotDirection,
} from '../../modules/cube-engine';
import { type CfopSubset } from '../../modules/alg-catalog';

export interface CaseSvgPreviewProps {
  setup: string;
  size?: number;
  subset?: CfopSubset;
  direction?: DirectionId;
  /** Optional 3D isometric camera slot override (used by Acubemy AF2L trapped-slot views). */
  cameraSlot?: SlotDirection;
  /** Legacy fallback props when `subset` is omitted. */
  maskNonU?: boolean;
  isometricF2l?: boolean;
}

/**
 * Calibrated Acubemy Western color scheme in CFOP Last-Layer orientation:
 * Yellow on Top (U), White on Bottom (D), Green in Front (F),
 * Orange on Right (R), Blue in Back (B), Red on Left (L).
 */
const FACE_HEX: Record<string, string> = {
  U: '#FFE62A', // Yellow (top)
  D: '#ECE8E2', // Warm soft white (bottom cross)
  F: '#1ABE57', // Green (front)
  R: '#FF801F', // Orange (right of green when yellow is on top)
  B: '#3D7CE0', // Blue (back)
  L: '#EB4242', // Red (left of green when yellow is on top)
};

const MASK_HEX = '#404040';

// 8 corners as [U/D sticker, CW1, CW2]
const CORNER_TRIPLETS: readonly (readonly [number, number, number])[] = [
  [8, 9, 20], // UFR
  [6, 18, 38], // UFL
  [0, 36, 47], // UBL
  [2, 45, 11], // UBR
  [29, 26, 15], // DFR
  [27, 44, 24], // DFL
  [33, 53, 42], // DBL
  [35, 17, 51], // DBR
];

// 12 edges as [primary, secondary]
const EDGE_PAIRS: readonly (readonly [number, number])[] = [
  [7, 19], // UF
  [5, 10], // UR
  [1, 46], // UB
  [3, 37], // UL
  [23, 12], // FR
  [21, 41], // FL
  [48, 14], // BR
  [50, 39], // BL
  [28, 25], // DF
  [32, 16], // DR
  [34, 52], // DB
  [30, 43], // DL
];

// 4 F2L slot cubie definitions for empty-slot masking and auto-camera targeting
const F2L_SLOT_DEFS: Record<
  SlotDirection,
  {
    cornerIdx: readonly [number, number, number];
    edgeIdx: readonly [number, number];
    cornerKey: string;
    edgeKey: string;
  }
> = {
  FR: { cornerIdx: [29, 26, 15], edgeIdx: [23, 12], cornerKey: 'DFR', edgeKey: 'FR' },
  FL: { cornerIdx: [27, 44, 24], edgeIdx: [21, 41], cornerKey: 'DFL', edgeKey: 'FL' },
  BR: { cornerIdx: [35, 17, 51], edgeIdx: [48, 14], cornerKey: 'BDR', edgeKey: 'BR' },
  BL: { cornerIdx: [33, 53, 42], edgeIdx: [50, 39], cornerKey: 'BDL', edgeKey: 'BL' },
};

const ALL_SLOTS: readonly SlotDirection[] = ['FR', 'FL', 'BR', 'BL'];
const FALLBACK_SLOT_ORDER: readonly SlotDirection[] = ['BR', 'FL', 'BL', 'FR'];

// 4 U-layer edge side stickers (masked dark gray on COLL diagrams)
const COLL_MASKED_EDGE_SIDE_INDICES = new Set<number>([46, 19, 37, 10]);

type Pt = [number, number];

function sortedKey(chars: readonly string[]): string {
  return [...chars].sort().join('');
}

function isIndicesSolved(facelets: string, indices: readonly number[]): boolean {
  return indices.every((idx) => facelets[idx] === SOLVED_FACELETS[idx]);
}

function isSlotSolved(facelets: string, slot: SlotDirection): boolean {
  const def = F2L_SLOT_DEFS[slot];
  return isIndicesSolved(facelets, def.cornerIdx) && isIndicesSolved(facelets, def.edgeIdx);
}

function bilerp(p00: Pt, p10: Pt, p11: Pt, p01: Pt, u: number, v: number): Pt {
  const topX = p00[0] + (p10[0] - p00[0]) * u;
  const topY = p00[1] + (p10[1] - p00[1]) * u;
  const botX = p01[0] + (p11[0] - p01[0]) * u;
  const botY = p01[1] + (p11[1] - p01[1]) * u;
  return [topX + (botX - topX) * v, topY + (botY - topY) * v];
}

function insetQuad(pts: readonly [Pt, Pt, Pt, Pt], inset = 0.1): [Pt, Pt, Pt, Pt] {
  const cx = (pts[0][0] + pts[1][0] + pts[2][0] + pts[3][0]) / 4;
  const cy = (pts[0][1] + pts[1][1] + pts[2][1] + pts[3][1]) / 4;
  return [
    [pts[0][0] + (cx - pts[0][0]) * inset, pts[0][1] + (cy - pts[0][1]) * inset],
    [pts[1][0] + (cx - pts[1][0]) * inset, pts[1][1] + (cy - pts[1][1]) * inset],
    [pts[2][0] + (cx - pts[2][0]) * inset, pts[2][1] + (cy - pts[2][1]) * inset],
    [pts[3][0] + (cx - pts[3][0]) * inset, pts[3][1] + (cy - pts[3][1]) * inset],
  ];
}

/**
 * Generates an SVG `<path>` for a convex quad with smooth quadratic Bezier rounded corners
 * (matching Acubemy's 27-path rounded-sticker isometric F2L renderer).
 */
function roundedQuadPath(pts: readonly [Pt, Pt, Pt, Pt], cornerRatio = 0.22): string {
  const cmds: string[] = [];
  for (let i = 0; i < 4; i++) {
    const prev = pts[(i + 3) % 4]!;
    const curr = pts[i]!;
    const next = pts[(i + 1) % 4]!;
    const pIn: Pt = [
      curr[0] + (prev[0] - curr[0]) * cornerRatio,
      curr[1] + (prev[1] - curr[1]) * cornerRatio,
    ];
    const pOut: Pt = [
      curr[0] + (next[0] - curr[0]) * cornerRatio,
      curr[1] + (next[1] - curr[1]) * cornerRatio,
    ];
    if (i === 0) {
      cmds.push(`M ${pIn[0].toFixed(2)} ${pIn[1].toFixed(2)}`);
    } else {
      cmds.push(`L ${pIn[0].toFixed(2)} ${pIn[1].toFixed(2)}`);
    }
    cmds.push(
      `Q ${curr[0].toFixed(2)} ${curr[1].toFixed(2)} ${pOut[0].toFixed(2)} ${pOut[1].toFixed(2)}`,
    );
  }
  cmds.push('Z');
  return cmds.join(' ');
}

function polyPoints(pts: readonly Pt[], decimals = 4): string {
  return pts.map(([x, y]) => `${x.toFixed(decimals)},${y.toFixed(decimals)}`).join(' ');
}

/**
 * Builds an exact 54-sticker hex map for 3D isometric F2L / AF2L / WV diagrams:
 * - Every U-layer cubie (4 corners + 4 edges that contain Yellow 'U') is identified at the
 *   piece level so ALL of its irrelevant side stickers are cleanly masked `#404040`!
 * - In `AF2L`: any non-target neighbor slot where BOTH corner and edge are unsolved (an open /
 *   empty slot trick like `R' U' R2 U R2' U' R` using empty BR) is also masked `#404040` —
 *   matching Acubemy's exact Advanced F2L visual language.
 * - In `WV`: U-center and every oriented Yellow ('U') sticker glow bright `#FFE62A`, while
 *   non-yellow side stickers of U-layer cubies stay masked `#404040`, highlighting both the
 *   paired FR slot and the Winter Variation Yellow corner pattern!
 */
function buildIsometricStickerColors(
  facelets: string,
  options: {
    highlightYellowU: boolean;
    targetSlot: SlotDirection;
    maskEmptyNeighborSlots: boolean;
  },
): string[] {
  const { highlightYellowU, targetSlot, maskEmptyNeighborSlots } = options;
  const uColor = facelets[4] ?? 'U';
  const colors = Array.from({ length: 54 }, (_, idx) => FACE_HEX[facelets[idx] ?? 'U'] ?? MASK_HEX);

  // Identify unsolved non-target F2L slots (either corner or edge displaced) in AF2L:
  // matches Acubemy's exact Advanced F2L masking where the target pair stays vivid while
  // displaced neighbor/trapped slots are cleanly masked dark gray `#404040`.
  const maskedCornerKeys = new Set<string>();
  const maskedEdgeKeys = new Set<string>();
  if (maskEmptyNeighborSlots) {
    for (const slot of ALL_SLOTS) {
      if (slot === targetSlot) continue;
      const def = F2L_SLOT_DEFS[slot];
      if (!isSlotSolved(facelets, slot)) {
        maskedCornerKeys.add(def.cornerKey);
        maskedEdgeKeys.add(def.edgeKey);
      }
    }
  }

  // U center
  colors[4] = highlightYellowU ? FACE_HEX.U! : MASK_HEX;

  // Piece-level masking for all 8 corners
  for (const [a, b, c] of CORNER_TRIPLETS) {
    const ca = facelets[a] ?? 'U';
    const cb = facelets[b] ?? 'U';
    const cc = facelets[c] ?? 'U';
    if (ca === uColor || cb === uColor || cc === uColor) {
      colors[a] = highlightYellowU && ca === uColor ? FACE_HEX.U! : MASK_HEX;
      colors[b] = highlightYellowU && cb === uColor ? FACE_HEX.U! : MASK_HEX;
      colors[c] = highlightYellowU && cc === uColor ? FACE_HEX.U! : MASK_HEX;
    } else if (maskedCornerKeys.size > 0 && maskedCornerKeys.has(sortedKey([ca, cb, cc]))) {
      colors[a] = MASK_HEX;
      colors[b] = MASK_HEX;
      colors[c] = MASK_HEX;
    }
  }

  // Piece-level masking for all 12 edges
  for (const [a, b] of EDGE_PAIRS) {
    const ea = facelets[a] ?? 'U';
    const eb = facelets[b] ?? 'U';
    if (ea === uColor || eb === uColor) {
      colors[a] = highlightYellowU && ea === uColor ? FACE_HEX.U! : MASK_HEX;
      colors[b] = highlightYellowU && eb === uColor ? FACE_HEX.U! : MASK_HEX;
    } else if (maskedEdgeKeys.size > 0 && maskedEdgeKeys.has(sortedKey([ea, eb]))) {
      colors[a] = MASK_HEX;
      colors[b] = MASK_HEX;
    }
  }

  return colors;
}

/**
 * Returns the (U, Left-Face, Right-Face) facelet index mapping so the target F2L slot
 * (`FR`, `FL`, `BR`, `BL`) always sits dead center in front of the 3D isometric camera.
 */
function getIsometricCameraMapping(slot: SlotDirection): {
  uIndex: (r: number, c: number) => number;
  leftOffset: number;
  rightOffset: number;
} {
  switch (slot) {
    case 'FL':
      return {
        uIndex: (r, c) => c * 3 + (2 - r),
        leftOffset: 36, // L
        rightOffset: 18, // F
      };
    case 'BR':
      return {
        uIndex: (r, c) => (2 - c) * 3 + r,
        leftOffset: 9, // R
        rightOffset: 45, // B
      };
    case 'BL':
      return {
        uIndex: (r, c) => (2 - r) * 3 + (2 - c),
        leftOffset: 45, // B
        rightOffset: 36, // L
      };
    case 'FR':
    default:
      return {
        uIndex: (r, c) => r * 3 + c,
        leftOffset: 18, // F
        rightOffset: 9, // R
      };
  }
}

function isSlotDirection(dir?: DirectionId): dir is SlotDirection {
  return dir === 'FR' || dir === 'FL' || dir === 'BR' || dir === 'BL';
}

/**
 * Acubemy-calibrated SVG algorithm diagram renderer:
 * - **F2L / AF2L**: Rounded-sticker 3D isometric cube with piece-level U-layer & empty-slot
 *   `#404040` masking, subtle dark cube body, and automatic camera targeting onto the active slot.
 * - **WV**: Rounded-sticker 3D isometric cube showing the paired FR slot + glowing Yellow U pattern.
 * - **OLL / PLL / COLL / ZBLL / OLLCP**: Exact Acubemy `viewBox="-0.88 -0.88 1.76 1.76"` 2D top-down
 *   3×3 grid with tight black plastic backing and bold outward-tapering trapezoid side strips.
 */
export function CaseSvgPreview({
  setup,
  size = 84,
  subset,
  direction,
  cameraSlot: cameraSlotOverride,
  maskNonU = false,
  isometricF2l = false,
}: CaseSvgPreviewProps) {
  const facelets = useMemo(() => {
    try {
      const applied = setup ? applyAlg(SOLVED_FACELETS, setup) : SOLVED_FACELETS;
      return getNormalizedFacelets(applied);
    } catch {
      return SOLVED_FACELETS;
    }
  }, [setup]);

  const useIsometric =
    subset === 'F2L' ||
    subset === 'AF2L' ||
    subset === 'WV' ||
    (!subset && isometricF2l);

  if (useIsometric) {
    const isWv = subset === 'WV';
    const isAf2l = subset === 'AF2L';

    const targetSlot: SlotDirection = isWv
      ? 'FR'
      : isSlotDirection(direction)
        ? direction
        : 'FR';

    let viewSlot: SlotDirection = cameraSlotOverride ?? targetSlot;

    // For AF2L cases without an explicit camera override whose target slot is already solved,
    // automatically rotate the 3D isometric camera onto the active unsolved slot.
    if (isAf2l && !cameraSlotOverride && isSlotSolved(facelets, viewSlot)) {
      const activeSlot = FALLBACK_SLOT_ORDER.find((s) => !isSlotSolved(facelets, s));
      if (activeSlot) viewSlot = activeSlot;
    }

    const stickerColors = buildIsometricStickerColors(facelets, {
      highlightYellowU: isWv,
      targetSlot,
      maskEmptyNeighborSlots: isAf2l,
    });
    const { uIndex, leftOffset, rightOffset } = getIsometricCameraMapping(viewSlot);

    // Subtle perspective-tapered 3D isometric vertices matching Acubemy's F2L cards
    const pTopBack: Pt = [50, 7];
    const pTopLeft: Pt = [11.5, 26];
    const pTopRight: Pt = [88.5, 26];
    const pCenter: Pt = [50, 47.5];
    const pBotLeft: Pt = [15.5, 71];
    const pBotFront: Pt = [50, 92.5];
    const pBotRight: Pt = [84.5, 71];

    const renderFaceGrid = (
      p00: Pt,
      p10: Pt,
      p11: Pt,
      p01: Pt,
      getColor: (r: number, c: number) => string,
      keyPrefix: string,
    ) =>
      Array.from({ length: 9 }, (_, i) => {
        const r = Math.floor(i / 3);
        const c = i % 3;
        const u0 = c / 3;
        const u1 = (c + 1) / 3;
        const v0 = r / 3;
        const v1 = (r + 1) / 3;
        const quad: [Pt, Pt, Pt, Pt] = [
          bilerp(p00, p10, p11, p01, u0, v0),
          bilerp(p00, p10, p11, p01, u1, v0),
          bilerp(p00, p10, p11, p01, u1, v1),
          bilerp(p00, p10, p11, p01, u0, v1),
        ];
        const pathD = roundedQuadPath(insetQuad(quad, 0.11), 0.22);
        return <path key={`${keyPrefix}-${i}`} d={pathD} fill={getColor(r, c)} />;
      });

    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className="shrink-0"
        aria-hidden="true"
      >
        {/* Crisp matte cube body silhouette strictly behind stickers (matches Acubemy sticker gaps) */}
        <polygon
          points={polyPoints([pTopBack, pTopRight, pBotRight, pBotFront, pBotLeft, pTopLeft], 2)}
          fill="#0F1114"
          stroke="#0F1114"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Top (U) Face */}
        {renderFaceGrid(
          pTopBack,
          pTopRight,
          pCenter,
          pTopLeft,
          (r, c) => stickerColors[uIndex(r, c)] ?? MASK_HEX,
          'u',
        )}
        {/* Front-Left Face */}
        {renderFaceGrid(
          pTopLeft,
          pCenter,
          pBotFront,
          pBotLeft,
          (r, c) => stickerColors[leftOffset + r * 3 + c] ?? MASK_HEX,
          'fl',
        )}
        {/* Front-Right Face */}
        {renderFaceGrid(
          pCenter,
          pTopRight,
          pBotRight,
          pBotFront,
          (r, c) => stickerColors[rightOffset + r * 3 + c] ?? MASK_HEX,
          'fr',
        )}
      </svg>
    );
  }

  // 2D Top-Down Last Layer (OLL, PLL, COLL, ZBLL, OLLCP, CUSTOM)
  // Exact Acubemy SVG geometry calibrated directly from live /statistics/oll & /statistics/pll
  const uColor = facelets[4] ?? 'U';
  const maskToOll = subset === 'OLL' || (!subset && maskNonU);
  const maskCollEdges = subset === 'COLL';

  const colorOf2d = (idx: number): string => {
    const ch = facelets[idx] ?? 'U';
    if (maskToOll) {
      return ch === uColor ? FACE_HEX.U! : MASK_HEX;
    }
    if (maskCollEdges && COLL_MASKED_EDGE_SIDE_INDICES.has(idx)) {
      return MASK_HEX;
    }
    return FACE_HEX[ch] ?? MASK_HEX;
  };

  const cellCenters = [-0.3704, 0, 0.3704] as const;
  const cellSize = 0.3148;
  const halfCell = cellSize / 2;

  const innerEdge = 0.5544;
  const outerEdge = 0.7184;
  const stripSpans: readonly { inner: readonly [number, number]; outer: readonly [number, number] }[] =
    [
      { inner: [-0.5441, -0.1852], outer: [-0.508, -0.172] },
      { inner: [-0.1745, 0.1745], outer: [-0.1625, 0.1625] },
      { inner: [0.1852, 0.5441], outer: [0.172, 0.508] },
    ];

  const topStripIndices = [47, 46, 45] as const; // B top row (left to right)
  const botStripIndices = [18, 19, 20] as const; // F top row (left to right)
  const leftStripIndices = [36, 37, 38] as const; // L top row (back to front)
  const rightStripIndices = [11, 10, 9] as const; // R top row (back to front)

  return (
    <svg
      width={size}
      height={size}
      viewBox="-0.88 -0.88 1.76 1.76"
      className="shrink-0"
      aria-hidden="true"
    >
      {/* Tight Rounded Black Plastic Backing strictly behind the 3×3 U Face */}
      <rect
        x="-0.5222"
        y="-0.5222"
        width="1.0444"
        height="1.0444"
        fill="#000000"
        stroke="#000000"
        strokeWidth="0.1"
        strokeLinejoin="round"
      />

      {/* Top Trapezoid Side Strips (Back face: 47, 46, 45) */}
      {topStripIndices.map((faceIdx, i) => {
        const { inner: [ix0, ix1], outer: [ox0, ox1] } = stripSpans[i]!;
        return (
          <polygon
            key={`tb-${faceIdx}`}
            points={polyPoints([
              [ox0, -outerEdge],
              [ox1, -outerEdge],
              [ix1, -innerEdge],
              [ix0, -innerEdge],
            ])}
            fill={colorOf2d(faceIdx)}
            stroke="#000000"
            strokeWidth="0.022"
            strokeLinejoin="round"
          />
        );
      })}

      {/* Bottom Trapezoid Side Strips (Front face: 18, 19, 20) */}
      {botStripIndices.map((faceIdx, i) => {
        const { inner: [ix0, ix1], outer: [ox0, ox1] } = stripSpans[i]!;
        return (
          <polygon
            key={`bb-${faceIdx}`}
            points={polyPoints([
              [ix0, innerEdge],
              [ix1, innerEdge],
              [ox1, outerEdge],
              [ox0, outerEdge],
            ])}
            fill={colorOf2d(faceIdx)}
            stroke="#000000"
            strokeWidth="0.022"
            strokeLinejoin="round"
          />
        );
      })}

      {/* Left Trapezoid Side Strips (Left face: 36, 37, 38) */}
      {leftStripIndices.map((faceIdx, i) => {
        const { inner: [iy0, iy1], outer: [oy0, oy1] } = stripSpans[i]!;
        return (
          <polygon
            key={`lb-${faceIdx}`}
            points={polyPoints([
              [-outerEdge, oy0],
              [-innerEdge, iy0],
              [-innerEdge, iy1],
              [-outerEdge, oy1],
            ])}
            fill={colorOf2d(faceIdx)}
            stroke="#000000"
            strokeWidth="0.022"
            strokeLinejoin="round"
          />
        );
      })}

      {/* Right Trapezoid Side Strips (Right face: 11, 10, 9) */}
      {rightStripIndices.map((faceIdx, i) => {
        const { inner: [iy0, iy1], outer: [oy0, oy1] } = stripSpans[i]!;
        return (
          <polygon
            key={`rb-${faceIdx}`}
            points={polyPoints([
              [innerEdge, iy0],
              [outerEdge, oy0],
              [outerEdge, oy1],
              [innerEdge, iy1],
            ])}
            fill={colorOf2d(faceIdx)}
            stroke="#000000"
            strokeWidth="0.022"
            strokeLinejoin="round"
          />
        );
      })}

      {/* 3×3 U Face Grid */}
      {Array.from({ length: 9 }, (_, i) => {
        const row = Math.floor(i / 3);
        const col = i % 3;
        return (
          <rect
            key={`u-${i}`}
            x={(cellCenters[col]! - halfCell).toFixed(4)}
            y={(cellCenters[row]! - halfCell).toFixed(4)}
            width={cellSize}
            height={cellSize}
            rx="0.015"
            fill={colorOf2d(i)}
          />
        );
      })}
    </svg>
  );
}
