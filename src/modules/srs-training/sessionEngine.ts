import {
  SOLVED_FACELETS,
  chunkTriggers,
  countStm,
  expandToPhysicalOuterMoves,
  formatAlg,
  getNormalizedFacelets,
  isSolved,
  parseAlg,
  simplifyAlg,
  stripAuf,
  type DirectionId,
} from '../cube-engine';
import {
  SLOT_DIRECTIONS,
  getAllDirectionsForMode,
  isCrossSolvedOnD,
  isF2lSlotSolved,
  isOllSolvedOnU,
  resolveDirectionalCase,
  type CatalogCase,
  type DirectionalAlgCase,
} from '../alg-catalog';
import { isEquivalentExecutedAlg } from '../cfop-analyzer';
import {
  type AlgPreferenceRecord,
  type SrsCardRecord,
  type SrsStage,
  type TrainingQueueMode,
} from '../storage-backup';
import { computeAutoRating } from './fsrsGrader';
import { SetupTracker } from './setupTracker';
import { buildSmartSrsReport } from './smartSrsEngine';
import {
  type DeckFilter,
  type RepControllerState,
  type TrainingDeckItem,
} from './types';

export interface BuildDeckInput {
  cases: readonly CatalogCase[];
  prefs: readonly AlgPreferenceRecord[];
  srsCards: readonly SrsCardRecord[];
  filter: DeckFilter;
  nowMs?: number;
  targetTps?: number;
}

/**
 * Builds a prioritized 4-direction training queue.
 * Ordering: Smart SRS urgency (habit drift + excess STM + slow recog/TPS + regression + FSRS due) -> Starred -> Base order.
 */
export function buildTrainingDeck(input: BuildDeckInput): TrainingDeckItem[] {
  const nowMs = input.nowMs ?? Date.now();
  const prefMap = new Map(input.prefs.map((p) => [p.directionalId, p]));
  const cardMap = new Map(input.srsCards.map((c) => [c.directionalId, c]));
  const smartReport = buildSmartSrsReport(input.srsCards, {
    nowMs,
    targetTps: input.targetTps ?? 4.5,
  });

  const allowedSubsets =
    input.filter.subsets && input.filter.subsets.length > 0
      ? new Set(input.filter.subsets)
      : null;
  const allowedDirs =
    input.filter.directions && input.filter.directions.length > 0
      ? new Set<DirectionId>(input.filter.directions)
      : null;

  const items: TrainingDeckItem[] = [];

  for (const baseCase of input.cases) {
    if (allowedSubsets && !allowedSubsets.has(baseCase.subset)) continue;

    const dirs = getAllDirectionsForMode(baseCase.mode);
    for (const dir of dirs) {
      if (allowedDirs && !allowedDirs.has(dir)) continue;

      const directionalId = `${baseCase.id}::${dir}`;
      const pref = prefMap.get(directionalId);
      const card = cardMap.get(directionalId) ?? null;
      const smartEval = smartReport.byDirectionalId.get(directionalId);

      const starred = pref?.starred ?? false;
      const habitFlagged = card?.habitFlagged ?? false;
      const isSmartDue = smartEval ? smartEval.needsReview : card !== null && card.dueAt <= nowMs;

      if (input.filter.source === 'habit' && !habitFlagged) continue;
      if (input.filter.source === 'due' && !habitFlagged && !isSmartDue) continue;
      if (input.filter.source === 'starred' && !starred) continue;

      const resolved = resolveDirectionalCase(baseCase, dir);
      const customChosen = pref?.customVariants.find((v) => v.id === pref.selectedVariantId);
      const builtInChosen = resolved.variants.find((v) => v.id === pref?.selectedVariantId);
      const chosen = customChosen ?? builtInChosen ?? resolved.variants[0]!;

      items.push({
        directionalId,
        caseId: baseCase.id,
        direction: dir,
        directionalCase: resolved,
        selectedMoves: chosen.moves,
        selectedTriggers: chosen.triggers || chunkTriggers(chosen.moves),
        selectedStm: chosen.stm,
        starred,
        habitFlagged,
        habitDriftCount: card?.habitDriftCount ?? 0,
        stage: card?.stage ?? 'learn',
        dueAt: card?.dueAt ?? nowMs,
        medianExecMs: card?.medianExecMs ?? null,
        srsCard: card,
      });
    }
  }

  // Sort: Smart SRS urgency score desc -> Habit-flagged -> Overdue FSRS -> Starred -> Case ID
  items.sort((a, b) => {
    const aEval = smartReport.byDirectionalId.get(a.directionalId);
    const bEval = smartReport.byDirectionalId.get(b.directionalId);
    const aScore = aEval?.needsReview ? aEval.urgencyScore : -1;
    const bScore = bEval?.needsReview ? bEval.urgencyScore : -1;
    if (aScore !== bScore) return bScore - aScore;
    if (a.habitFlagged !== b.habitFlagged) return a.habitFlagged ? -1 : 1;
    if (a.habitDriftCount !== b.habitDriftCount) return b.habitDriftCount - a.habitDriftCount;
    const aDue = a.srsCard !== null && a.dueAt <= nowMs;
    const bDue = b.srsCard !== null && b.dueAt <= nowMs;
    if (aDue !== bDue) return aDue ? -1 : 1;
    if (aDue && bDue && a.dueAt !== b.dueAt) return a.dueAt - b.dueAt;
    if (a.starred !== b.starred) return a.starred ? -1 : 1;
    return a.directionalId.localeCompare(b.directionalId);
  });

  const limit = input.filter.limit ?? 30;
  return items.slice(0, limit);
}

export interface BuildDeckFromIdsInput {
  cases: readonly CatalogCase[];
  prefs: readonly AlgPreferenceRecord[];
  srsCards: readonly SrsCardRecord[];
  directionalIds: readonly string[];
  nowMs?: number;
}

/**
 * Builds an exact training deck from an ordered list of user-chosen directionalIds
 * (e.g. from a saved custom training session), preserving user selection order.
 */
export function buildTrainingDeckFromIds(input: BuildDeckFromIdsInput): TrainingDeckItem[] {
  const nowMs = input.nowMs ?? Date.now();
  const caseMap = new Map(input.cases.map((c) => [c.id, c]));
  const prefMap = new Map(input.prefs.map((p) => [p.directionalId, p]));
  const cardMap = new Map(input.srsCards.map((c) => [c.directionalId, c]));

  const items: TrainingDeckItem[] = [];
  const seen = new Set<string>();

  for (const directionalId of input.directionalIds) {
    if (seen.has(directionalId)) continue;
    const sepIdx = directionalId.lastIndexOf('::');
    if (sepIdx <= 0) continue;
    const caseId = directionalId.slice(0, sepIdx);
    const dir = directionalId.slice(sepIdx + 2) as DirectionId;

    const baseCase = caseMap.get(caseId);
    if (!baseCase) continue;
    const validDirs = getAllDirectionsForMode(baseCase.mode);
    if (!validDirs.includes(dir)) continue;

    seen.add(directionalId);
    const pref = prefMap.get(directionalId);
    const card = cardMap.get(directionalId) ?? null;

    const resolved = resolveDirectionalCase(baseCase, dir);
    const customChosen = pref?.customVariants.find((v) => v.id === pref.selectedVariantId);
    const builtInChosen = resolved.variants.find((v) => v.id === pref?.selectedVariantId);
    const chosen = customChosen ?? builtInChosen ?? resolved.variants[0]!;

    items.push({
      directionalId,
      caseId: baseCase.id,
      direction: dir,
      directionalCase: resolved,
      selectedMoves: chosen.moves,
      selectedTriggers: chosen.triggers || chunkTriggers(chosen.moves),
      selectedStm: chosen.stm,
      starred: pref?.starred ?? false,
      habitFlagged: card?.habitFlagged ?? false,
      habitDriftCount: card?.habitDriftCount ?? 0,
      stage: card?.stage ?? 'learn',
      dueAt: card?.dueAt ?? nowMs,
      medianExecMs: card?.medianExecMs ?? null,
      srsCard: card,
    });
  }

  return items;
}

export interface NextQueuePositionInput {
  queueMode: TrainingQueueMode;
  deckLength: number;
  currentIndex: number;
  drillRepIndex: number;
  drillCount: number;
  loopRound: number;
  rng?: () => number;
}

export interface NextQueuePositionResult {
  nextIndex: number;
  nextDrillRepIndex: number;
  nextLoopRound: number;
  sessionComplete: boolean;
}

/**
 * Pure state-transition helper for the 3 Training scramble/queue playback modes:
 * - `random`: picks a random case (avoiding immediate repeat when deckLength > 1).
 * - `loop`: advances sequentially 0 -> 1 -> ... -> N-1 -> 0, incrementing loopRound on wrap.
 * - `drill`: stays locked on the current fixed algorithm continuously (unlimited reps)
 *            until the user explicitly chooses to switch to another algorithm.
 */
export function pickNextQueuePosition(input: NextQueuePositionInput): NextQueuePositionResult {
  const {
    queueMode,
    deckLength,
    currentIndex,
    drillRepIndex,
    loopRound,
    rng = Math.random,
  } = input;

  if (deckLength <= 0) {
    return {
      nextIndex: 0,
      nextDrillRepIndex: 0,
      nextLoopRound: loopRound,
      sessionComplete: true,
    };
  }

  if (queueMode === 'drill') {
    return {
      nextIndex: currentIndex,
      nextDrillRepIndex: drillRepIndex + 1,
      nextLoopRound: loopRound,
      sessionComplete: false,
    };
  }

  if (queueMode === 'random') {
    if (deckLength === 1) {
      return {
        nextIndex: 0,
        nextDrillRepIndex: 0,
        nextLoopRound: loopRound,
        sessionComplete: false,
      };
    }
    // Avoid picking the exact same case twice in a row when 2+ cases exist
    const raw = Math.floor(rng() * (deckLength - 1));
    const nextIndex = raw >= currentIndex ? raw + 1 : raw;
    return {
      nextIndex,
      nextDrillRepIndex: 0,
      nextLoopRound: loopRound,
      sessionComplete: false,
    };
  }

  // `loop` mode: sequential wrap-around
  const nextIndex = (currentIndex + 1) % deckLength;
  const wrapped = nextIndex === 0;
  return {
    nextIndex,
    nextDrillRepIndex: 0,
    nextLoopRound: wrapped ? loopRound + 1 : loopRound,
    sessionComplete: false,
  };
}

/**
 * Picks the scramble index within a case's non-spoiling scramble pool:
 * - In `random` mode: chooses a random scramble different from `prevIndex` when `poolSize > 1`.
 * - In `loop` / `drill` mode: rotates sequentially `#1 -> #2 -> #3 -> #1`.
 */
export function pickScrambleIndex(opts: {
  queueMode: TrainingQueueMode;
  poolSize: number;
  prevIndex: number | undefined;
  advance: boolean;
  rng?: () => number;
}): number {
  const { queueMode, poolSize, prevIndex, advance, rng = Math.random } = opts;
  if (poolSize <= 1) return 0;

  if (!advance) {
    if (prevIndex !== undefined) {
      return ((prevIndex % poolSize) + poolSize) % poolSize;
    }
    return queueMode === 'random' ? Math.floor(rng() * poolSize) : 0;
  }

  if (queueMode === 'random') {
    if (prevIndex === undefined) return Math.floor(rng() * poolSize);
    const prevNorm = ((prevIndex % poolSize) + poolSize) % poolSize;
    const raw = Math.floor(rng() * (poolSize - 1));
    return raw >= prevNorm ? raw + 1 : raw;
  }

  return prevIndex === undefined ? 0 : (((prevIndex + 1) % poolSize) + poolSize) % poolSize;
}

const AUF_CHOICES = ['', 'U', "U'", 'U2'] as const;

export function pickRandomAuf(rng: () => number = Math.random): string {
  return AUF_CHOICES[Math.floor(rng() * AUF_CHOICES.length)]!;
}

export interface TrainingRepOptions {
  directionalCase: DirectionalAlgCase;
  targetAlgMoves: string;
  targetExecMs: number;
  stage: SrsStage;
  strictAlgMode: boolean;
  /** Which index inside directionalCase.scrambles to use for this rep (wraps modulo pool length). */
  scrambleIndex?: number;
  randomAuf?: string;
  initialFacelets?: string;
}

/**
 * Stateful controller for one single Learn / Fade / Blind Drill repetition on GAN i4.
 * Transitions: `setup` -> `ready` -> `executing` -> `result`.
 */
export class TrainingRepController {
  private readonly opts: TrainingRepOptions;
  private readonly randomAuf: string;
  private readonly activeSetupScramble: string;
  private readonly scrambleIndex: number;
  private readonly scramblePoolSize: number;
  private readonly setupTracker: SetupTracker;
  private phase: RepControllerState['phase'];
  private executedMoves: string[] = [];
  private usedHint = false;
  private wrongTurns = 0;
  private setupCompletedAtMs: number | null = null;
  private firstExecMoveAtMs: number | null = null;
  private lastExecMoveAtMs: number | null = null;
  private result: RepControllerState['result'] = null;

  constructor(opts: TrainingRepOptions) {
    this.opts = opts;
    this.randomAuf =
      opts.randomAuf !== undefined
        ? opts.randomAuf
        : opts.stage === 'review' && opts.directionalCase.mode === 'angle'
          ? pickRandomAuf()
          : '';

    const pool =
      opts.directionalCase.scrambles && opts.directionalCase.scrambles.length > 0
        ? opts.directionalCase.scrambles
        : [opts.directionalCase.setup];
    this.scramblePoolSize = pool.length;
    const rawIdx = opts.scrambleIndex ?? 0;
    this.scrambleIndex = ((rawIdx % pool.length) + pool.length) % pool.length;
    const chosenBaseSetup = pool[this.scrambleIndex]!;

    const fullSetupRaw = this.randomAuf
      ? formatAlg(simplifyAlg(parseAlg(`${chosenBaseSetup} ${this.randomAuf}`)))
      : chosenBaseSetup;
    const fullSetup = expandToPhysicalOuterMoves(fullSetupRaw);
    this.activeSetupScramble = fullSetup;

    this.setupTracker = new SetupTracker(fullSetup, opts.initialFacelets ?? SOLVED_FACELETS);
    const snap = this.setupTracker.getSnapshot();
    this.phase = snap.completed ? 'ready' : 'setup';
    if (snap.completed) {
      this.setupCompletedAtMs = Date.now();
    }
  }

  markHintUsed(): void {
    this.usedHint = true;
  }

  skipSetupToReady(nowMs = Date.now()): void {
    this.phase = 'ready';
    this.setupCompletedAtMs = nowMs;
  }

  resetSetupToInitial(): void {
    if (this.phase === 'setup' || this.phase === 'ready') {
      this.setupTracker.resetToInitial();
      const snap = this.setupTracker.getSnapshot();
      this.phase = snap.completed ? 'ready' : 'setup';
      this.setupCompletedAtMs = snap.completed ? Date.now() : null;
    }
  }

  private hasReachedSolvedState(currentFacelets: string): boolean {
    const norm = getNormalizedFacelets(currentFacelets);
    const crossDone = isCrossSolvedOnD(norm);
    const allF2lDone =
      crossDone && SLOT_DIRECTIONS.every((slot) => isF2lSlotSolved(norm, slot));
    const subset = this.opts.directionalCase.subset;
    const dir = this.opts.directionalCase.direction;
    const targetSlotSolved =
      subset === 'AF2L' &&
      this.executedMoves.length >= 2 &&
      crossDone &&
      (dir === 'FR' || dir === 'FL' || dir === 'BR' || dir === 'BL') &&
      isF2lSlotSolved(norm, dir);
    return (
      isSolved(currentFacelets) ||
      ((subset === 'F2L' || subset === 'AF2L') && allF2lDone) ||
      targetSlotSolved ||
      ((subset === 'OLL' || subset === 'WV') && allF2lDone && isOllSolvedOnU(norm))
    );
  }

  private finalizeSolvedRep(timestampMs: number): void {
    const recogMs =
      this.setupCompletedAtMs !== null && this.firstExecMoveAtMs !== null
        ? Math.max(0, Math.round(this.firstExecMoveAtMs - this.setupCompletedAtMs))
        : 0;
    const execMs =
      this.firstExecMoveAtMs !== null
        ? Math.max(50, Math.round(timestampMs - this.firstExecMoveAtMs))
        : 50;

    const collapsed = formatAlg(simplifyAlg(parseAlg(this.executedMoves.join(' '))));
    const actualStm = countStm(stripAuf(parseAlg(collapsed)));
    const matchedSavedAlg = isEquivalentExecutedAlg(
      this.executedMoves,
      this.opts.targetAlgMoves,
    );

    const autoRating = computeAutoRating({
      solvedCorrectly: true,
      matchedSavedAlg,
      strictAlgMode: this.opts.strictAlgMode,
      usedHint: this.usedHint,
      wrongTurns: this.wrongTurns,
      recognitionMs: recogMs,
      executionMs: execMs,
      targetExecMs: this.opts.targetExecMs,
    });

    this.result = {
      recognitionMs: recogMs,
      executionMs: execMs,
      totalMs: recogMs + execMs,
      actualMoves: [...this.executedMoves],
      actualStm,
      matchedSavedAlg,
      usedHint: this.usedHint,
      wrongTurns: this.wrongTurns,
      autoRating,
    };
    this.phase = 'result';
  }

  syncFacelets(currentFacelets: string, timestampMs = Date.now()): RepControllerState {
    if (this.phase === 'result') {
      return this.getState();
    }
    // Authoritative hardware FACELETS recovery during execution (e.g. dropped final M/S/E packet).
    // Use the hardware timestamp of the last received move (+50ms est. final turn) rather than
    // wall-clock Date.now() so 500ms-1000ms BLE / FACELETS wait lag is NEVER added to executionMs!
    if (this.phase === 'executing') {
      if (this.hasReachedSolvedState(currentFacelets)) {
        const effectiveEndMs =
          this.lastExecMoveAtMs !== null
            ? Math.min(timestampMs, this.lastExecMoveAtMs + 50)
            : timestampMs;
        this.finalizeSolvedRep(effectiveEndMs);
      }
      return this.getState();
    }
    const snap = this.setupTracker.syncFacelets(currentFacelets);
    if (snap.completed) {
      if (this.phase !== 'ready') {
        this.phase = 'ready';
        this.setupCompletedAtMs = timestampMs;
      }
    } else if (this.phase === 'ready') {
      this.phase = 'setup';
      this.setupCompletedAtMs = null;
    }
    return this.getState();
  }

  handleMove(moveStr: string, currentFacelets: string, timestampMs = Date.now()): RepControllerState {
    if (this.phase === 'result') return this.getState();

    if (this.phase === 'setup') {
      const snap = this.setupTracker.pushMove(moveStr, currentFacelets);
      if (snap.completed) {
        this.phase = 'ready';
        this.setupCompletedAtMs = timestampMs;
      }
      return this.getState();
    }

    if (this.phase === 'ready') {
      this.phase = 'executing';
      this.firstExecMoveAtMs = timestampMs;
    }

    this.lastExecMoveAtMs = timestampMs;
    this.executedMoves.push(moveStr);

    // Check subset-accurate completion:
    // - Full cube solved ALWAYS counts as done (handles PLL, ZBLL, COLL, OLLCP, etc.)
    // - OLL / WV also complete as soon as all 4 F2L slots + entire U face orientation are solved
    //   (even if the user executed an alternate OLL variant that yields a different PLL!)
    // - F2L / AF2L also complete as soon as D-cross + all 4 F2L slots are solved!
    if (this.hasReachedSolvedState(currentFacelets)) {
      this.finalizeSolvedRep(timestampMs);
    }

    return this.getState();
  }

  getState(): RepControllerState {
    return {
      phase: this.phase,
      stage: this.opts.stage,
      setup: this.setupTracker.getSnapshot(),
      activeSetupScramble: this.activeSetupScramble,
      scrambleIndex: this.scrambleIndex,
      scramblePoolSize: this.scramblePoolSize,
      randomAuf: this.randomAuf,
      executedMoves: [...this.executedMoves],
      usedHint: this.usedHint,
      wrongTurns: this.wrongTurns,
      setupCompletedAtMs: this.setupCompletedAtMs,
      firstExecMoveAtMs: this.firstExecMoveAtMs,
      result: this.result,
    };
  }
}
