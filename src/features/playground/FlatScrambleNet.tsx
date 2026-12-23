import { useMemo } from 'react';
import { SOLVED_FACELETS, applyAlg } from '../../modules/cube-engine';

interface FlatScrambleNetProps {
  scramble: string;
}

const STICKER_HEX: Record<string, string> = {
  U: '#F8FAFC', // White U (standard WCA scramble net orientation)
  R: '#EF4444', // Red R
  F: '#22C55E', // Green F
  D: '#FACC15', // Yellow D
  L: '#F97316', // Orange L
  B: '#3B82F6', // Blue B
};

// Net layout: U at (1,0), L at (0,1), F at (1,1), R at (2,1), B at (3,1), D at (1,2)
const FACES: readonly { offset: number; gx: number; gy: number }[] = [
  { offset: 0, gx: 1, gy: 0 }, // U
  { offset: 36, gx: 0, gy: 1 }, // L
  { offset: 18, gx: 1, gy: 1 }, // F
  { offset: 9, gx: 2, gy: 1 }, // R
  { offset: 45, gx: 3, gy: 1 }, // B
  { offset: 27, gx: 1, gy: 2 }, // D
];

/**
 * Clean WCA 2D unfolded 6-face scramble net preview used in Regular Cube Mode.
 */
export function FlatScrambleNet({ scramble }: FlatScrambleNetProps) {
  const facelets = useMemo(() => {
    try {
      return scramble ? applyAlg(SOLVED_FACELETS, scramble) : SOLVED_FACELETS;
    } catch {
      return SOLVED_FACELETS;
    }
  }, [scramble]);

  const cell = 11;
  const gap = 1.5;
  const faceGap = 4;
  const faceSpan = cell * 3 + gap * 2;
  const width = faceSpan * 4 + faceGap * 3 + 4;
  const height = faceSpan * 3 + faceGap * 2 + 4;

  return (
    <svg
      width={Math.round(width * 1.15)}
      height={Math.round(height * 1.15)}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Sơ đồ 2D trạng thái scramble"
      className="select-none"
    >
      {FACES.map((f) => {
        const fx = 2 + f.gx * (faceSpan + faceGap);
        const fy = 2 + f.gy * (faceSpan + faceGap);
        return (
          <g key={f.offset}>
            {Array.from({ length: 9 }, (_, i) => {
              const r = Math.floor(i / 3);
              const c = i % 3;
              const ch = facelets[f.offset + i] ?? 'U';
              return (
                <rect
                  key={i}
                  x={fx + c * (cell + gap)}
                  y={fy + r * (cell + gap)}
                  width={cell}
                  height={cell}
                  rx={2}
                  fill={STICKER_HEX[ch] ?? '#2A2E39'}
                />
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
