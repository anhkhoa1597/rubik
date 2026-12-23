import {
  SOLVED_FACELETS,
  advanceScrambleTracker,
  applyAlg,
  createScrambleTracker,
  expandToPhysicalOuterMoves,
  formatMove,
  getNormalizedFacelets,
  isSolved,
  parseAlg,
  reconcileScrambleTrackerWithFacelets,
  type ScrambleTrackerState,
} from '../cube-engine';
import { type SetupSnapshot } from './types';

/**
 * Guides the user through setting up ANY CFOP case on their GAN i4 smart cube.
 *
 * Key guarantees:
 * 1. Always expands rotations (`x/y/z`), wide moves (`r/l/u/d/f/b`), and slice moves (`M/E/S`)
 *    into 100% pure physical outer-face turns (`U/R/F/D/L/B`) so GAN i4 never stalls on un-emittable tokens.
 * 2. Supports clean Undo (`R -> R'`, `R2 -> R' -> R'`) and opposite-face commutativity (`L/R`, `U/D`, `F/B`).
 * 3. Displays clean collapsed WCA tokens (`R2`, `D2`, `U2`) and immediately finishes if the cube
 *    reaches the exact target state via any alternate path.
 */
export class SetupTracker {
  private readonly targetFaceletsNormalized: string;
  private readonly targetFaceletsRaw: string;
  private tracker: ScrambleTrackerState;
  private completed = false;

  constructor(setupAlg: string, initialFacelets: string = SOLVED_FACELETS) {
    const physicalSetup = expandToPhysicalOuterMoves(setupAlg);
    this.tracker = createScrambleTracker(physicalSetup);
    this.targetFaceletsRaw = applyAlg(SOLVED_FACELETS, physicalSetup);
    this.targetFaceletsNormalized = getNormalizedFacelets(this.targetFaceletsRaw);

    if (
      this.tracker.tokens.length === 0 ||
      getNormalizedFacelets(initialFacelets) === this.targetFaceletsNormalized
    ) {
      this.markCompleted();
    } else if (initialFacelets && !isSolved(initialFacelets)) {
      this.syncFacelets(initialFacelets);
    }
  }

  pushMove(moveStr: string, currentFacelets: string): SetupSnapshot {
    if (this.completed) return this.getSnapshot();

    // Direct state match finishes setup immediately regardless of path
    if (getNormalizedFacelets(currentFacelets) === this.targetFaceletsNormalized) {
      this.markCompleted();
      return this.getSnapshot();
    }

    // Solved-cube auto-reset: whenever the physical cube is completely solved (and setup
    // itself is non-trivial), snap cleanly back to step 0 with ZERO yellow recovery errors!
    if (isSolved(currentFacelets) && !isSolved(this.targetFaceletsRaw)) {
      this.resetToInitial();
      return this.getSnapshot();
    }

    const parsed = parseAlg(moveStr);
    for (const tok of parsed) {
      if (tok.amount === 2) {
        const single = formatMove({ base: tok.base, amount: 1 });
        this.tracker = advanceScrambleTracker(this.tracker, single);
        this.tracker = advanceScrambleTracker(this.tracker, single);
      } else {
        this.tracker = advanceScrambleTracker(this.tracker, formatMove(tok));
      }
    }

    if (
      this.tracker.completed ||
      getNormalizedFacelets(currentFacelets) === this.targetFaceletsNormalized
    ) {
      this.markCompleted();
    } else if (this.tracker.wrongMoves.length > 0) {
      const reconciled = reconcileScrambleTrackerWithFacelets(this.tracker, currentFacelets);
      if (reconciled.completed) {
        this.markCompleted();
      } else if (reconciled.wrongMoves.length === 0) {
        this.tracker = reconciled;
      }
    }

    return this.getSnapshot();
  }

  /**
   * Reconciles setup progress against an authoritative physical cube state snapshot
   * (e.g. BLE FACELETS sync, reconnect, or tab focus regain).
   */
  syncFacelets(currentFacelets: string): SetupSnapshot {
    if (!currentFacelets || currentFacelets.length !== 54) {
      return this.getSnapshot();
    }

    if (getNormalizedFacelets(currentFacelets) === this.targetFaceletsNormalized) {
      this.markCompleted();
      return this.getSnapshot();
    }

    if (isSolved(currentFacelets) && !isSolved(this.targetFaceletsRaw)) {
      this.resetToInitial();
      return this.getSnapshot();
    }

    const reconciled = reconcileScrambleTrackerWithFacelets(this.tracker, currentFacelets);
    this.tracker = reconciled;
    this.completed = reconciled.completed;
    return this.getSnapshot();
  }

  resetToInitial(): void {
    this.completed = false;
    this.tracker = createScrambleTracker(this.tracker.scramble);
  }

  private markCompleted(): void {
    this.completed = true;
    this.tracker = {
      ...this.tracker,
      tokenProgress: this.tracker.tokens.map((t) => t.amount),
      tokenIdx: this.tracker.tokens.length,
      halfTurnPending: false,
      halfTurnDir: null,
      wrongMoves: [],
      recoveryMoves: [],
      completed: true,
    };
  }

  getSnapshot(): SetupSnapshot {
    const remainingSetupMoves: string[] = [];
    let completedCount = 0;

    for (let i = 0; i < this.tracker.tokens.length; i++) {
      const tok = this.tracker.tokens[i]!;
      const prog = this.tracker.tokenProgress[i] ?? 0;
      if (prog === tok.amount) {
        completedCount += 1;
        continue;
      }
      if (tok.amount === 2 && (prog === 1 || prog === 3)) {
        // Show the single remaining quarter-turn to finish this half-turn cleanly
        remainingSetupMoves.push(formatMove({ base: tok.base, amount: prog === 3 ? 3 : 1 }));
      } else {
        remainingSetupMoves.push(formatMove(tok));
      }
    }

    const recoveryMoves = [...this.tracker.recoveryMoves];
    const expectedNextMove = recoveryMoves[0] ?? remainingSetupMoves[0] ?? null;

    return {
      totalMoves: this.tracker.tokens.length,
      completedCount,
      remainingSetupMoves,
      recoveryMoves,
      expectedNextMove,
      completed: this.completed,
      targetFacelets: this.targetFaceletsRaw,
      tracker: this.tracker,
    };
  }
}
