import { describe, expect, it } from 'vitest';
import {
  SOLVED_FACELETS,
  advanceScrambleTracker,
  applyAlg,
  applyMove,
  createScrambleTracker,
  getScrambleTokenStatuses,
} from '../../src/modules/cube-engine';

/** Helper that plays a sequence of quarter moves through BOTH physical cube state & ScrambleTracker */
function playMoves(scramble: string, moves: readonly string[]) {
  let state = createScrambleTracker(scramble);
  let facelets = SOLVED_FACELETS;
  for (const m of moves) {
    facelets = applyMove(facelets, m);
    state = advanceScrambleTracker(state, m, facelets);
  }
  return { state, facelets };
}

describe('scrambleTracker: clean undo & opposite-face commutativity (L/R, U/D, F/B)', () => {
  it('treats R followed immediately by R\' as clean undo (NOT a wrong move!)', () => {
    let st = createScrambleTracker('R U F2');
    st = advanceScrambleTracker(st, 'R');
    expect(st.tokenIdx).toBe(1);
    expect(st.recoveryMoves).toEqual([]);

    // Undo R with R' -> cleanly rewinds back to R active with ZERO red error!
    st = advanceScrambleTracker(st, "R'");
    expect(st.tokenIdx).toBe(0);
    expect(st.wrongMoves).toEqual([]);
    expect(st.recoveryMoves).toEqual([]);
    expect(getScrambleTokenStatuses(st)).toEqual(['active', 'pending', 'pending']);

    // Continuing normally completes scramble cleanly
    const { state, facelets } = playMoves('R U F2', ['R', "R'", 'R', 'U', 'F', 'F']);
    expect(state.completed).toBe(true);
    expect(facelets).toBe(applyAlg(SOLVED_FACELETS, 'R U F2'));
  });

  it('cleanly rewinds a completed double move (R2 -> R\' -> half yellow -> R\' -> active)', () => {
    let st = createScrambleTracker('R2 U');
    st = advanceScrambleTracker(st, 'R');
    st = advanceScrambleTracker(st, 'R');
    expect(st.tokenIdx).toBe(1);

    // Turning R' after completing R2 rewinds R2 back to yellow half-turn with ZERO error
    st = advanceScrambleTracker(st, "R'");
    expect(st.tokenIdx).toBe(0);
    expect(st.halfTurnPending).toBe(true);
    expect(st.recoveryMoves).toEqual([]);
    expect(getScrambleTokenStatuses(st)).toEqual(['half', 'pending']);

    // Turning R' once more fully undoes R2 back to active
    st = advanceScrambleTracker(st, "R'");
    expect(st.tokenIdx).toBe(0);
    expect(st.halfTurnPending).toBe(false);
    expect(st.recoveryMoves).toEqual([]);
    expect(getScrambleTokenStatuses(st)).toEqual(['active', 'pending']);
  });

  it('allows commuting opposite faces (L/R, U/D, F/B) out of order and interleaved without error', () => {
    // Scramble starts with L R' U -> doing R' BEFORE L is 100% valid!
    let st = createScrambleTracker("L R' U");
    st = advanceScrambleTracker(st, "R'");
    expect(st.recoveryMoves).toEqual([]);
    expect(st.tokenIdx).toBe(0); // L still active
    expect(getScrambleTokenStatuses(st)).toEqual(['active', 'just-done', 'pending']);

    // Now doing L finishes BOTH L and R', advancing straight to U!
    st = advanceScrambleTracker(st, 'L');
    expect(st.recoveryMoves).toEqual([]);
    expect(st.tokenIdx).toBe(2);
    expect(getScrambleTokenStatuses(st)).toEqual(['just-done', 'done', 'active']);

    // Interleaved R2 L2 U executed as R, L, R, L
    const interleaved = playMoves('R2 L2 U', ['R', 'L', 'R', 'L', 'U']);
    expect(interleaved.state.recoveryMoves).toEqual([]);
    expect(interleaved.state.completed).toBe(true);
    expect(interleaved.facelets).toBe(applyAlg(SOLVED_FACELETS, 'R2 L2 U'));

    // Also works for U/D and F/B pairs!
    const udFb = playMoves("U D' F B2", ["D'", 'U', 'B', 'F', 'B']);
    expect(udFb.state.recoveryMoves).toEqual([]);
    expect(udFb.state.completed).toBe(true);
    expect(udFb.facelets).toBe(applyAlg(SOLVED_FACELETS, "U D' F B2"));
  });

  it('allows undoing R past a commuting L\' turn, but flags error when an interfering U/F/B/D turn lies between', () => {
    // 1. Commuting undo: R L' U -> do R, then L', then undo R' -> commutes past L' cleanly!
    let st = createScrambleTracker("R L' U");
    st = advanceScrambleTracker(st, 'R');
    st = advanceScrambleTracker(st, "L'");
    expect(st.tokenIdx).toBe(2);

    st = advanceScrambleTracker(st, "R'");
    expect(st.recoveryMoves).toEqual([]);
    expect(st.tokenIdx).toBe(0);
    expect(getScrambleTokenStatuses(st)).toEqual(['active', 'done', 'pending']);

    // Re-doing R + U finishes exact scramble!
    const res = playMoves("R L' U", ['R', "L'", "R'", 'R', 'U']);
    expect(res.state.completed).toBe(true);
    expect(res.facelets).toBe(applyAlg(SOLVED_FACELETS, "R L' U"));

    // 2. Interfering turn between R and R': R U L -> do R, then U, then R' -> U AFFECTS R -> MUST flag error!
    let bad = createScrambleTracker('R U L');
    bad = advanceScrambleTracker(bad, 'R');
    bad = advanceScrambleTracker(bad, 'U');
    bad = advanceScrambleTracker(bad, "R'");
    expect(bad.recoveryMoves).toEqual(['R']);
  });

  it('flags interfering axis moves (U/D/F/B when L/R is expected) as wrong turns', () => {
    for (const interfering of ['U', "D'", 'F', "B'"]) {
      let st = createScrambleTracker('R U F');
      st = advanceScrambleTracker(st, interfering);
      expect(st.recoveryMoves.length).toBe(1);
    }
  });

  it('commutes valid R progress even while recovering from a stray L move before U', () => {
    let st = createScrambleTracker('R U F');
    // Stray L when R is expected -> L must be undone before U
    st = advanceScrambleTracker(st, 'L');
    expect(st.recoveryMoves).toEqual(["L'"]);

    // User executes R anyway -> R commutes with L, so R completes while ONLY L' remains to undo!
    st = advanceScrambleTracker(st, 'R');
    expect(st.tokenIdx).toBe(1);
    expect(st.recoveryMoves).toEqual(["L'"]);

    // User undoes L' -> clean path directly at U!
    st = advanceScrambleTracker(st, "L'");
    expect(st.recoveryMoves).toEqual([]);
    expect(st.tokenIdx).toBe(1);
    expect(getScrambleTokenStatuses(st)).toEqual(['done', 'active', 'pending']);
  });

  it('collapses 4 consecutive same-face turns (R4 = identity) cleanly back to active without stuck error', () => {
    let st = createScrambleTracker('R U');
    st = advanceScrambleTracker(st, 'R'); // done (prog=1)
    st = advanceScrambleTracker(st, 'R'); // overshoot -> wrong=[R]
    expect(st.recoveryMoves).toEqual(["R'"]);
    st = advanceScrambleTracker(st, 'R'); // wrong=[R2]
    st = advanceScrambleTracker(st, 'R'); // R4 = identity -> collapsed back to R active!
    expect(st.recoveryMoves).toEqual([]);
    expect(st.tokenIdx).toBe(0);
  });

  it('auto-resets scramble cleanly back to step 0 when too many wrong turns (>4) accumulate', () => {
    let st = createScrambleTracker("F2 R B U' R F U' R D'");
    // Make 2 valid moves first (F2, R)
    st = advanceScrambleTracker(st, 'F');
    st = advanceScrambleTracker(st, 'F');
    st = advanceScrambleTracker(st, 'R');
    expect(st.tokenIdx).toBe(2);

    // 4 stray interfering turns -> shows compact 4 recovery moves (never overflows!)
    st = advanceScrambleTracker(st, 'U');
    st = advanceScrambleTracker(st, 'F');
    st = advanceScrambleTracker(st, 'D');
    st = advanceScrambleTracker(st, 'L');
    expect(st.recoveryMoves).toHaveLength(4);

    // 5th stray turn -> exceeds MAX_SCRAMBLE_RECOVERY_MOVES (4) -> auto-resets cleanly back to step 0!
    st = advanceScrambleTracker(st, 'F');
    expect(st.recoveryMoves).toEqual([]);
    expect(st.wrongMoves).toEqual([]);
    expect(st.tokenIdx).toBe(0);
    expect(st.completed).toBe(false);
  });
});
