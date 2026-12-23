import { formatMove, invertAlg, parseAlg, simplifyAlg, type MoveToken } from './alg';
import {
  SOLVED_FACELETS,
  applyAlg,
  applyBaseMove,
  getNormalizedFacelets,
  isSolved,
} from './state';

export type ScrambleTokenStatus = 'done' | 'just-done' | 'half' | 'active' | 'pending';

/**
 * Maximum number of unsimplified wrong turns shown as red recovery guidance.
 * Beyond this threshold (5+ stray turns off-path), the tracker cleanly resets
 * back to the initial scramble state instead of flooding the screen with red moves.
 */
export const MAX_SCRAMBLE_RECOVERY_MOVES = 4;

/**
 * Parallel-face axes on a 3x3x3 cube:
 * - Axis 0: U / D (commute with each other)
 * - Axis 1: R / L (commute with each other)
 * - Axis 2: F / B (commute with each other)
 */
const FACE_AXIS: Record<string, number> = {
  U: 0,
  D: 0,
  R: 1,
  L: 1,
  F: 2,
  B: 2,
};

function getAxis(base: string): number {
  return FACE_AXIS[base] ?? -1;
}

function facesCommuteOpposite(a: string, b: string): boolean {
  if (a === b) return false;
  const axA = getAxis(a);
  return axA >= 0 && axA === getAxis(b);
}

export interface ScrambleTrackerState {
  scramble: string;
  tokens: MoveToken[];
  /** Per-token executed quarter-turn angle mod 4 (0 = unstarted, 1 = CW, 2 = 180°, 3 = CCW). */
  tokenProgress: number[];
  expectedFacelets: string;
  /** Index of the earliest incomplete scramble token (0..tokens.length). */
  tokenIdx: number;
  /** True when the earliest incomplete token is a double move (e.g. D2) at 90° progress. */
  halfTurnPending: boolean;
  /** Direction of the first half-turn (+1 CW or -1 CCW) for the earliest incomplete double move. */
  halfTurnDir: 1 | -1 | null;
  /** Token index that just finished on the last move (for brief green flash). */
  justCompletedIdx: number | null;
  /** Wrong turns accumulated off the scramble path (in chronological order). */
  wrongMoves: MoveToken[];
  /** Inverse moves the user must perform to undo wrong turns (shown in bold red!). */
  recoveryMoves: string[];
  completed: boolean;
}

function deriveTrackerFlags(
  tokens: readonly MoveToken[],
  tokenProgress: readonly number[],
  wrongMoves: MoveToken[],
  justCompletedIdx: number | null,
): Pick<
  ScrambleTrackerState,
  'tokenIdx' | 'halfTurnPending' | 'halfTurnDir' | 'justCompletedIdx' | 'wrongMoves' | 'recoveryMoves' | 'completed'
> {
  let frontier = tokens.length;
  for (let i = 0; i < tokens.length; i++) {
    if ((tokenProgress[i] ?? 0) !== tokens[i]!.amount) {
      frontier = i;
      break;
    }
  }

  const frontierTok = tokens[frontier];
  const frontierProg = tokenProgress[frontier] ?? 0;
  const isHalf = Boolean(
    frontierTok && frontierTok.amount === 2 && (frontierProg === 1 || frontierProg === 3),
  );
  const halfDir: 1 | -1 | null = isHalf ? (frontierProg === 3 ? -1 : 1) : null;
  const recoveryMoves = invertAlg(wrongMoves).map((t) => formatMove(t));

  return {
    tokenIdx: frontier,
    halfTurnPending: isHalf,
    halfTurnDir: halfDir,
    justCompletedIdx,
    wrongMoves,
    recoveryMoves,
    completed: wrongMoves.length === 0 && frontier >= tokens.length,
  };
}

export function createScrambleTracker(scramble: string): ScrambleTrackerState {
  let tokens: MoveToken[] = [];
  let expectedFacelets = SOLVED_FACELETS;
  try {
    tokens = parseAlg(scramble);
    expectedFacelets = scramble ? applyAlg(SOLVED_FACELETS, scramble) : SOLVED_FACELETS;
  } catch {
    tokens = [];
  }
  const tokenProgress = tokens.map(() => 0);
  return {
    scramble,
    tokens,
    tokenProgress,
    expectedFacelets,
    ...deriveTrackerFlags(tokens, tokenProgress, [], null),
  };
}

function parseQuarterMove(move: string): MoveToken | null {
  try {
    const parsed = parseAlg(move);
    return parsed[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Attempts to apply `moveTok` onto the current valid scramble progress without creating an error:
 * 1. Forward/in-block progress on the active frontier's same-axis commuting block
 *    (so `L` and `R`, `U` and `D`, `F` and `B` can be executed in either order or interleaved!).
 * 2. Clean undo/rewind of a recently completed move (e.g. `R` followed by `R'`, or `R2` followed by `R'`),
 *    even past opposite commuting faces (e.g. `R L' R'` cleanly undoes `R` while keeping `L'` done!).
 * Returns updated `{ tokenProgress, justCompletedIdx }` or `null` if the move interferes with the path.
 */
function tryApplyValidScrambleMove(
  tokens: readonly MoveToken[],
  prevProgress: readonly number[],
  frontier: number,
  moveTok: MoveToken,
): { tokenProgress: number[]; justCompletedIdx: number | null } | null {
  const moveAxis = getAxis(moveTok.base);
  if (moveAxis < 0) return null;

  // 1. Check the active frontier's same-axis commuting block (e.g. [R, L'] or [R2, L2])
  let blockEnd = frontier - 1;
  if (frontier < tokens.length) {
    const frontierAxis = getAxis(tokens[frontier]!.base);
    blockEnd = frontier;
    while (
      blockEnd + 1 < tokens.length &&
      getAxis(tokens[blockEnd + 1]!.base) === frontierAxis
    ) {
      blockEnd++;
    }

    if (moveAxis === frontierAxis) {
      for (let i = frontier; i <= blockEnd; i++) {
        const tok = tokens[i]!;
        if (tok.base !== moveTok.base) continue;

        const currProg = prevProgress[i] ?? 0;
        const nextProg = (currProg + moveTok.amount) % 4;

        // Double move (e.g. R2): 0 <-> 1/3 (half) <-> 2 (done) are all valid non-error states
        if (tok.amount === 2) {
          const next = [...prevProgress];
          next[i] = nextProg;
          return {
            tokenProgress: next,
            justCompletedIdx: nextProg === 2 ? i : null,
          };
        }

        // Quarter turn (CW=1 or CCW=3): completing (0 -> target) OR undoing (target -> 0)
        if ((currProg === 0 && nextProg === tok.amount) || (currProg === tok.amount && nextProg === 0)) {
          const next = [...prevProgress];
          next[i] = nextProg;
          return {
            tokenProgress: next,
            justCompletedIdx: nextProg === tok.amount ? i : null,
          };
        }

        // Same face but wrong direction (e.g. expecting R, turned R') -> cannot commute past itself
        return null;
      }
    }
  }

  // 2. Walk backward from the last touched token to allow clean Undo / Rewind
  //    (commuting freely past opposite same-axis faces like L <-> R, stopping at any interfering axis like U/D/F/B!)
  const scanStart = Math.min(tokens.length - 1, Math.max(blockEnd, frontier - 1));
  for (let k = scanStart; k >= 0; k--) {
    const tok = tokens[k]!;
    const currProg = prevProgress[k] ?? 0;
    if (currProg === 0) continue; // Untouched token does not block commutation

    if (tok.base === moveTok.base) {
      const nextProg = (currProg + moveTok.amount) % 4;
      // Clean undo of quarter turn (target -> 0) OR clean rewind of completed double move (2 -> 1 or 3, or half -> 0/2)
      const isCleanRewind =
        (tok.amount === 2 && (nextProg === 1 || nextProg === 3 || nextProg === 0 || nextProg === 2)) ||
        (tok.amount !== 2 && currProg === tok.amount && nextProg === 0);

      if (isCleanRewind) {
        const next = [...prevProgress];
        next[k] = nextProg;
        return {
          tokenProgress: next,
          justCompletedIdx: nextProg === tok.amount ? k : null,
        };
      }
      // Overshot same face (e.g. R done, then another R -> R2) -> genuine error needing R' recovery
      return null;
    }

    // Different face that has already been turned: only opposite same-axis faces commute!
    if (!facesCommuteOpposite(tok.base, moveTok.base)) {
      return null;
    }
  }

  return null;
}

/**
 * Advances a live GAN i4 scramble tracker by one move.
 * Supports:
 * - Clean undo of a completed or half-completed move (e.g. `R` then `R'` rewinds `R` without red error).
 * - Opposite-face commutativity (`L`/`R`, `U`/`D`, `F`/`B`): commuting turns can be executed in either
 *   order, interleaved (`R2 L2` as `R L R L`), or undone past each other without triggering false errors.
 * - Interfering turns (e.g. turning `U/D/F/B` when `L/R` is expected) trigger red recovery guidance.
 */
export function advanceScrambleTracker(
  state: ScrambleTrackerState,
  moveStr: string,
  liveFacelets?: string,
): ScrambleTrackerState {
  if (state.completed) return state;

  // Immediate state match shortcut (cube physically reached exact scrambled state)
  if (
    liveFacelets &&
    !isSolved(state.expectedFacelets) &&
    getNormalizedFacelets(liveFacelets) === getNormalizedFacelets(state.expectedFacelets)
  ) {
    const doneProgress = state.tokens.map((t) => t.amount);
    return {
      ...state,
      tokenProgress: doneProgress,
      tokenIdx: state.tokens.length,
      halfTurnPending: false,
      halfTurnDir: null,
      justCompletedIdx: state.tokens.length - 1,
      wrongMoves: [],
      recoveryMoves: [],
      completed: true,
    };
  }

  // Solved-cube auto-reset: whenever the physical cube is completely solved (and the scramble
  // itself is non-trivial), snap cleanly back to step 0 with ZERO red recovery errors.
  if (liveFacelets && isSolved(liveFacelets) && !isSolved(state.expectedFacelets)) {
    return createScrambleTracker(state.scramble);
  }

  const moveTok = parseQuarterMove(moveStr);
  if (!moveTok) return state;

  // If currently recovering from wrong move(s):
  if (state.wrongMoves.length > 0) {
    // If incoming move strictly commutes with EVERY stray move in wrongMoves,
    // allow it to make valid forward/undo progress on the scramble while preserving wrongMoves!
    const commutesWithAllWrong = state.wrongMoves.every((w) =>
      facesCommuteOpposite(w.base, moveTok.base),
    );
    if (commutesWithAllWrong) {
      const applied = tryApplyValidScrambleMove(
        state.tokens,
        state.tokenProgress,
        state.tokenIdx,
        moveTok,
      );
      if (applied) {
        return {
          ...state,
          tokenProgress: applied.tokenProgress,
          ...deriveTrackerFlags(
            state.tokens,
            applied.tokenProgress,
            state.wrongMoves,
            applied.justCompletedIdx,
          ),
        };
      }
    }

    const nextWrong = simplifyAlg([...state.wrongMoves, moveTok]);

    // If the user strayed too far off the scramble path (> 4 recovery moves),
    // cleanly reset the scramble back to step 0 instead of flooding the screen with red symbols!
    if (nextWrong.length > MAX_SCRAMBLE_RECOVERY_MOVES) {
      const fresh = createScrambleTracker(state.scramble);
      return liveFacelets ? reconcileScrambleTrackerWithFacelets(fresh, liveFacelets) : fresh;
    }

    // Special collapse: if remaining wrong stack simplifies to a single move that cleanly
    // undoes the preceding scramble move (e.g. R done, then R R R -> R4 = identity!), collapse cleanly!
    if (nextWrong.length === 1) {
      const collapsed = tryApplyValidScrambleMove(
        state.tokens,
        state.tokenProgress,
        state.tokenIdx,
        nextWrong[0]!,
      );
      if (collapsed) {
        return {
          ...state,
          tokenProgress: collapsed.tokenProgress,
          ...deriveTrackerFlags(state.tokens, collapsed.tokenProgress, [], collapsed.justCompletedIdx),
        };
      }
    }

    return {
      ...state,
      ...deriveTrackerFlags(state.tokens, state.tokenProgress, nextWrong, null),
    };
  }

  if (state.tokenIdx >= state.tokens.length) {
    return { ...state, completed: true };
  }

  // Try valid forward progress, opposite-face commuting turn, or clean undo
  const applied = tryApplyValidScrambleMove(
    state.tokens,
    state.tokenProgress,
    state.tokenIdx,
    moveTok,
  );
  if (applied) {
    return {
      ...state,
      tokenProgress: applied.tokenProgress,
      ...deriveTrackerFlags(state.tokens, applied.tokenProgress, [], applied.justCompletedIdx),
    };
  }

  // Interfering wrong turn -> push to wrongMoves stack and compute red recovery move(s)
  const wrongMoves = simplifyAlg([moveTok]);
  const wrongState: ScrambleTrackerState = {
    ...state,
    ...deriveTrackerFlags(state.tokens, state.tokenProgress, wrongMoves, null),
  };
  // Safety net: if a prior BLE packet was dropped and the physical cube actually matches
  // a valid prefix (or completed) state of the scramble, self-heal immediately!
  if (liveFacelets) {
    const healed = reconcileScrambleTrackerWithFacelets(wrongState, liveFacelets);
    if (healed.wrongMoves.length === 0) {
      return healed;
    }
  }
  return wrongState;
}

function computeTrackedFacelets(state: ScrambleTrackerState): string {
  let cur = SOLVED_FACELETS;
  for (let i = 0; i < state.tokens.length; i++) {
    const prog = state.tokenProgress[i] ?? 0;
    if (prog === 1 || prog === 2 || prog === 3) {
      cur = applyBaseMove(cur, state.tokens[i]!.base, prog);
    }
  }
  for (const w of state.wrongMoves) {
    cur = applyBaseMove(cur, w.base, w.amount);
  }
  return cur;
}

/**
 * Reconciles a scramble tracker against the physical smart cube's authoritative 54-sticker state.
 * Guarantees the scramble UI/status ALWAYS catches up after BLE packet loss, reconnect,
 * route switching, SyncCubeModal confirmation, or scramble history browsing:
 * 1. Physical cube matches target scrambled state -> immediately marks scramble `completed: true`.
 * 2. Physical cube is solved -> cleanly resets to step 0 with zero red recovery errors.
 * 3. Tracker is already cleanly aligned with `liveFacelets` (including commuting moves) -> unchanged.
 * 4. Physical cube matches an intermediate prefix (or double-move half-turn) of the scramble ->
 *    snaps cleanly to that step with zero red recovery errors.
 * 5. Tracker was stale-completed while cube no longer matches target -> drops `completed` back to step 0.
 */
export function reconcileScrambleTrackerWithFacelets(
  state: ScrambleTrackerState,
  liveFacelets: string,
): ScrambleTrackerState {
  if (!liveFacelets || liveFacelets.length !== 54 || state.tokens.length === 0) {
    return state;
  }

  const targetIsSolved = isSolved(state.expectedFacelets);
  if (targetIsSolved) return state;

  const normLive = getNormalizedFacelets(liveFacelets);
  const normExpected = getNormalizedFacelets(state.expectedFacelets);

  // 1. Exact target scrambled state match -> mark scramble COMPLETED immediately!
  if (normLive === normExpected) {
    if (state.completed && state.wrongMoves.length === 0) {
      return state;
    }
    const doneProgress = state.tokens.map((t) => t.amount);
    return {
      ...state,
      tokenProgress: doneProgress,
      tokenIdx: state.tokens.length,
      halfTurnPending: false,
      halfTurnDir: null,
      justCompletedIdx: state.tokens.length - 1,
      wrongMoves: [],
      recoveryMoves: [],
      completed: true,
    };
  }

  // 2. Exact solved state -> reset cleanly to step 0
  if (isSolved(liveFacelets)) {
    const isAlreadyFresh =
      !state.completed &&
      state.tokenIdx === 0 &&
      state.wrongMoves.length === 0 &&
      !state.halfTurnPending &&
      state.tokenProgress.every((p) => p === 0);
    return isAlreadyFresh ? state : createScrambleTracker(state.scramble);
  }

  // 3. If tracker has no errors and its tracked facelets already agree with physical cube, preserve as-is
  //    (preserves commuting opposite-face progress like doing L before R in `R L` and `justCompletedIdx`).
  if (state.wrongMoves.length === 0 && !state.completed) {
    const tracked = computeTrackedFacelets(state);
    if (getNormalizedFacelets(tracked) === normLive) {
      return state;
    }
  }

  // 4. Scan all prefix states (and double-move half-turns) from furthest progress back to step 1
  type PrefixCandidate = { progress: number[] };
  const candidates: PrefixCandidate[] = [];
  let cur = SOLVED_FACELETS;
  for (let i = 0; i < state.tokens.length; i++) {
    const tok = state.tokens[i]!;
    if (tok.amount === 2) {
      const halfCw = applyBaseMove(cur, tok.base, 1);
      if (getNormalizedFacelets(halfCw) === normLive) {
        const progress = state.tokens.map((t, idx) => (idx < i ? t.amount : idx === i ? 1 : 0));
        candidates.push({ progress });
      }
      const halfCcw = applyBaseMove(cur, tok.base, 3);
      if (getNormalizedFacelets(halfCcw) === normLive) {
        const progress = state.tokens.map((t, idx) => (idx < i ? t.amount : idx === i ? 3 : 0));
        candidates.push({ progress });
      }
    }
    cur = applyBaseMove(cur, tok.base, tok.amount);
    if (i < state.tokens.length - 1 && getNormalizedFacelets(cur) === normLive) {
      const progress = state.tokens.map((t, idx) => (idx <= i ? t.amount : 0));
      candidates.push({ progress });
    }
  }

  if (candidates.length > 0) {
    // Prefer furthest matched prefix along the scramble
    const best = candidates[candidates.length - 1]!;
    return {
      ...state,
      tokenProgress: best.progress,
      ...deriveTrackerFlags(state.tokens, best.progress, [], null),
    };
  }

  // 5. Cube is in an unrelated state: if tracker was falsely marked completed, clear stale completion
  if (state.completed) {
    return createScrambleTracker(state.scramble);
  }

  return state;
}

export function getScrambleTokenStatuses(state: ScrambleTrackerState): ScrambleTokenStatus[] {
  return state.tokens.map((tok, i) => {
    const prog = state.tokenProgress[i] ?? 0;
    if (prog === tok.amount) {
      return i === state.justCompletedIdx ? 'just-done' : 'done';
    }
    if (tok.amount === 2 && (prog === 1 || prog === 3)) {
      return 'half';
    }
    if (i === state.tokenIdx) {
      return 'active';
    }
    return 'pending';
  });
}
