import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import {
  advanceScrambleTracker,
  createScrambleTracker,
} from '../../src/modules/cube-engine';
import { ScrambleTokenSequence } from '../../src/components/ScrambleTokenSequence';

afterEach(() => {
  cleanup();
});

describe('ScrambleTokenSequence smooth motion states', () => {
  it('keeps completed animation class across rapid consecutive turns while growing the next token', () => {
    const initial = createScrambleTracker("R U2 F'");
    const { rerender } = render(
      <ScrambleTokenSequence tracker={initial} interactive wcaNotation testId="seq" />,
    );

    const getToken = (idx: number) =>
      screen.getByTestId('seq').querySelector(`[data-scramble-token-index="${idx}"]`)!;

    // Step 0: R is active (scaled up), U2 and F' are pending
    expect(getToken(0).className).toContain('scramble-token--active');
    expect(getToken(1).className).toContain('scramble-token--pending');
    expect(getToken(2).className).toContain('scramble-token--pending');

    // Turn R -> R enters green->gray shrink animation, U2 grows active!
    const afterR = advanceScrambleTracker(initial, 'R');
    rerender(<ScrambleTokenSequence tracker={afterR} interactive wcaNotation testId="seq" />);
    expect(getToken(0).className).toContain('scramble-token--completed');
    expect(getToken(1).className).toContain('scramble-token--active');
    expect(getToken(2).className).toContain('scramble-token--pending');

    // First 90° of U2 -> R STILL keeps scramble-token--completed uninterrupted, U2 pulses half!
    const afterU = advanceScrambleTracker(afterR, 'U');
    rerender(<ScrambleTokenSequence tracker={afterU} interactive wcaNotation testId="seq" />);
    expect(getToken(0).className).toContain('scramble-token--completed');
    expect(getToken(1).className).toContain('scramble-token--half');

    // Second 90° of U2 -> U2 also enters scramble-token--completed, F' grows active!
    const afterU2 = advanceScrambleTracker(afterU, 'U');
    rerender(<ScrambleTokenSequence tracker={afterU2} interactive wcaNotation testId="seq" />);
    expect(getToken(0).className).toContain('scramble-token--completed');
    expect(getToken(1).className).toContain('scramble-token--completed');
    expect(getToken(2).className).toContain('scramble-token--active');
  });

  it('cleanly rewinds token animation on undo and avoids false green re-flash on remount after recovery', () => {
    let st = createScrambleTracker("R U F'");
    st = advanceScrambleTracker(st, 'R');
    st = advanceScrambleTracker(st, 'U');

    // Clean undo of U -> U returns to active, R remains completed
    const { rerender, unmount } = render(
      <ScrambleTokenSequence tracker={st} interactive wcaNotation testId="seq" />,
    );
    const getToken = (idx: number) =>
      screen.getByTestId('seq').querySelector(`[data-scramble-token-index="${idx}"]`)!;

    // On initial mount with R='done', U='just-done': R starts settled (no false re-flash), U animates
    expect(getToken(0).className).toContain('scramble-token--done-settled');
    expect(getToken(1).className).toContain('scramble-token--completed');
    expect(getToken(2).className).toContain('scramble-token--active');

    const undoneU = advanceScrambleTracker(st, "U'");
    rerender(<ScrambleTokenSequence tracker={undoneU} interactive wcaNotation testId="seq" />);
    expect(getToken(1).className).toContain('scramble-token--active');
    expect(getToken(2).className).toContain('scramble-token--pending');

    // Re-doing U triggers fresh green->gray completion animation
    const redoneU = advanceScrambleTracker(undoneU, 'U');
    rerender(<ScrambleTokenSequence tracker={redoneU} interactive wcaNotation testId="seq" />);
    expect(getToken(1).className).toContain('scramble-token--completed');

    // Simulating remount after wrong-move recovery (justCompletedIdx = null): already-done tokens stay settled
    unmount();
    const afterWrong = advanceScrambleTracker(redoneU, 'B');
    const recovered = advanceScrambleTracker(afterWrong, "B'");
    render(<ScrambleTokenSequence tracker={recovered} interactive wcaNotation testId="seq" />);
    expect(getToken(0).className).toContain('scramble-token--done-settled');
    expect(getToken(1).className).toContain('scramble-token--done-settled');
    expect(getToken(2).className).toContain('scramble-token--active');
  });
});
