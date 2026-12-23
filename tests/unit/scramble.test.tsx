import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  SOLVED_FACELETS,
  applyAlg,
  isSolved,
  parseAlg,
} from '../../src/modules/cube-engine';
import {
  generateFallbackScramble,
  generateScramble333,
  validateScramble333,
} from '../../src/modules/cube-engine/scramble';
import { Cube3D } from '../../src/modules/cube-engine/Cube3D';
import { AlgAnimator } from '../../src/modules/cube-engine/AlgAnimator';

describe('cube-engine: scramble service', () => {
  it('generates valid 20-move non-redundant fallback scrambles', () => {
    const scramble = generateFallbackScramble(20);
    const tokens = parseAlg(scramble);
    expect(tokens).toHaveLength(20);
    expect(validateScramble333(scramble)).toBe(true);
    expect(isSolved(applyAlg(SOLVED_FACELETS, scramble))).toBe(false);
  });

  it('rejects scrambles with consecutive identical faces or redundant opposite-axis triplets', () => {
    expect(validateScramble333("R R' U2 F")).toBe(false);
    expect(validateScramble333('R L R2 U')).toBe(false);
    expect(validateScramble333("R U' F2 D L2 B'")).toBe(true);
  });

  it('produces a valid scramble via async generateScramble333', async () => {
    const scramble = await generateScramble333({ preferRandomState: false });
    expect(validateScramble333(scramble)).toBe(true);
    expect(parseAlg(scramble).length).toBeGreaterThanOrEqual(18);
  });
});

describe('cube-engine: Cube3D & AlgAnimator', () => {
  it('renders 54 stickers matching the provided facelets state', () => {
    const { container } = render(<Cube3D facelets={SOLVED_FACELETS} size={200} />);
    const stickers = container.querySelectorAll('[data-sticker-index]');
    expect(stickers).toHaveLength(54);
  });

  it('steps through an algorithm forward, backward, and resets cleanly in AlgAnimator', () => {
    const alg = "R U R' U'";
    render(<AlgAnimator alg={alg} />);

    expect(screen.getByTestId('animator-step')).toHaveTextContent('0 / 4');

    const nextBtn = screen.getByRole('button', { name: /bước tiếp/i });
    const prevBtn = screen.getByRole('button', { name: /bước trước/i });
    const resetBtn = screen.getByRole('button', { name: /đặt lại/i });

    fireEvent.click(nextBtn);
    expect(screen.getByTestId('animator-step')).toHaveTextContent('1 / 4');

    fireEvent.click(nextBtn);
    expect(screen.getByTestId('animator-step')).toHaveTextContent('2 / 4');

    fireEvent.click(prevBtn);
    expect(screen.getByTestId('animator-step')).toHaveTextContent('1 / 4');

    fireEvent.click(resetBtn);
    expect(screen.getByTestId('animator-step')).toHaveTextContent('0 / 4');
  });
});
