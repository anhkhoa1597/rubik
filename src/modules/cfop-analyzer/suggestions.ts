import { getAlgStartSetup, type DirectionId, type SlotDirection } from '../cube-engine';
import { type CaseLookupIndex, type CfopSubset } from '../alg-catalog';
import { type SolveDetailRecord } from '../storage-backup';

export type SuggestionReason = 'forgot_or_wrong' | 'slow_recognition' | 'too_slow' | 'learn_optimal';

export interface PostSolveSuggestion {
  id: string;
  reason: SuggestionReason;
  directionalId: string;
  caseId: string;
  caseName: string;
  subset: CfopSubset;
  mode: 'slot' | 'angle';
  direction: DirectionId;
  setup: string;
  previewCamera?: SlotDirection;
  recommendedAlg: string;
  recommendedStm: number;
  actualStm: number;
  actualTimeMs: number;
  stmDelta: number;
  timeDeltaMs: number;
  title: string;
  descriptionLead: string;
  descriptionAccent: string;
  launchMode: 'learn' | 'drill';
}

export interface ExtractSuggestionsOptions {
  showRefreshSuggestions: boolean;
  showLearnSuggestions: boolean;
}

function isF2lSubset(subset: CfopSubset): boolean {
  return subset === 'F2L' || subset === 'AF2L';
}

/**
 * Inspects a completed smart-cube solve's CFOP phases & Habit-Breaker findings to surface
 * concise, actionable post-solve refresh / speed-drill / learn-optimal suggestion cards.
 * Never nags for `better_than_saved` improvisations!
 */
export function extractPostSolveSuggestions(
  detail: SolveDetailRecord,
  lookupIndex: CaseLookupIndex,
  options: ExtractSuggestionsOptions,
): PostSolveSuggestion[] {
  const out: PostSolveSuggestion[] = [];
  const seenDirectional = new Set<string>();

  const betterIds = new Set(
    detail.habitFindings
      .filter((f) => f.verdict === 'better_than_saved')
      .map((f) => f.directionalId),
  );

  // 1. Highest priority: Habit-Breaker findings (forgot/wrong alg OR too slow on saved alg)
  if (options.showRefreshSuggestions) {
    for (const f of detail.habitFindings) {
      if (f.verdict === 'better_than_saved') continue;
      if (f.verdict !== 'habit_drift' && !f.slowExecution) continue;

      const resolved = lookupIndex.getByDirectionalId(f.directionalId);
      if (!resolved || seenDirectional.has(f.directionalId)) continue;

      const isF2l = isF2lSubset(resolved.subset);
      const isForgotOrWrong = f.verdict === 'habit_drift' && f.stmDelta > 0;
      // For F2L / AF2L, ONLY suggest when the formula itself is long / wrong / suboptimal;
      // never nag purely for slow recognition or pause duration.
      if (isF2l && !isForgotOrWrong) continue;

      seenDirectional.add(f.directionalId);
      const isTwoLookLike = f.stmDelta >= 5;
      const actualSec = (f.actualTimeMs / 1000).toFixed(2);
      const deltaSec = (Math.max(0, f.timeDeltaMs) / 1000).toFixed(2);

      if (isForgotOrWrong) {
        out.push({
          id: `sug-${detail.solveId}-${f.directionalId}`,
          reason: 'forgot_or_wrong',
          directionalId: f.directionalId,
          caseId: resolved.caseId,
          caseName: resolved.name,
          subset: resolved.subset,
          mode: resolved.mode,
          direction: resolved.direction,
          setup: getAlgStartSetup(f.savedAlgMoves, resolved.previewSetup),
          previewCamera: resolved.previewCamera,
          recommendedAlg: f.savedAlgMoves,
          recommendedStm: f.savedAlgStm,
          actualStm: f.actualStm,
          actualTimeMs: f.actualTimeMs,
          stmDelta: f.stmDelta,
          timeDeltaMs: f.timeDeltaMs,
          title: 'Đã đến lúc ôn lại thế này',
          descriptionLead: isTwoLookLike
            ? `Bạn vừa xoay kiểu 2-look / dư +${f.stmDelta} bước (${f.actualStm} vs ${f.savedAlgStm} STM). Cần `
            : `Bạn vừa xoay lệch công thức đã lưu (+${f.stmDelta} STM). Cần `,
          descriptionAccent: 'ôn nhanh lại không?',
          launchMode: 'learn',
        });
      } else {
        out.push({
          id: `sug-${detail.solveId}-${f.directionalId}`,
          reason: 'too_slow',
          directionalId: f.directionalId,
          caseId: resolved.caseId,
          caseName: resolved.name,
          subset: resolved.subset,
          mode: resolved.mode,
          direction: resolved.direction,
          setup: getAlgStartSetup(f.savedAlgMoves, resolved.previewSetup),
          previewCamera: resolved.previewCamera,
          recommendedAlg: f.savedAlgMoves,
          recommendedStm: f.savedAlgStm,
          actualStm: f.actualStm,
          actualTimeMs: f.actualTimeMs,
          stmDelta: f.stmDelta,
          timeDeltaMs: f.timeDeltaMs,
          title: 'Thế này xoay hơi chậm',
          descriptionLead: `Mất ${actualSec}s (chậm hơn +${deltaSec}s so với tốc độ chuẩn). Muốn `,
          descriptionAccent: 'drill phản xạ nhanh?',
          launchMode: 'drill',
        });
      }
    }
  }

  // 2. Secondary: Recognized phases with FUMBLE (slow pause/hesitation) or BLUNDER (inefficient unstarred case)
  for (const phase of detail.phases) {
    if (!phase.directionalId || seenDirectional.has(phase.directionalId)) continue;
    if (betterIds.has(phase.directionalId)) continue;

    const resolved = lookupIndex.getByDirectionalId(phase.directionalId);
    if (!resolved) continue;
    const primary = resolved.variants[0];
    if (!primary) continue;

    const isF2l = isF2lSubset(resolved.subset);
    const stmOver = phase.stm - primary.stm;
    const isVeryInefficient = stmOver >= 4 || phase.qualityTag === 'blunder';
    const isSlowRecog = !isF2l && phase.recognitionMs >= 1100;
    const isSlowExec =
      !isF2l &&
      (phase.executionMs >= 3400 ||
        phase.durationMs >= 4500 ||
        (phase.qualityTag === 'fumble' && !isSlowRecog));

    if (isVeryInefficient && options.showLearnSuggestions) {
      seenDirectional.add(phase.directionalId);
      out.push({
        id: `sug-${detail.solveId}-${phase.directionalId}`,
        reason: 'learn_optimal',
        directionalId: phase.directionalId,
        caseId: resolved.caseId,
        caseName: resolved.name,
        subset: resolved.subset,
        mode: resolved.mode,
        direction: resolved.direction,
        setup: getAlgStartSetup(primary.moves, resolved.previewSetup),
        previewCamera: resolved.previewCamera,
        recommendedAlg: primary.moves,
        recommendedStm: primary.stm,
        actualStm: phase.stm,
        actualTimeMs: phase.durationMs,
        stmDelta: Math.max(0, stmOver),
        timeDeltaMs: 0,
        title: 'Gợi ý học công thức tối ưu',
        descriptionLead: `Bạn vừa giải mất ${phase.stm} STM (công thức tối ưu chỉ ${primary.stm} STM). Muốn `,
        descriptionAccent: 'xem & học nhanh không?',
        launchMode: 'learn',
      });
    } else if ((isSlowRecog || isSlowExec) && options.showRefreshSuggestions) {
      seenDirectional.add(phase.directionalId);
      const sec = (phase.durationMs / 1000).toFixed(2);
      const recogSec = (phase.recognitionMs / 1000).toFixed(2);
      const execSec = (phase.executionMs / 1000).toFixed(2);
      const prioritizeRecog =
        isSlowRecog && (!isSlowExec || phase.recognitionMs / 1100 >= phase.executionMs / 3400);

      if (prioritizeRecog) {
        out.push({
          id: `sug-${detail.solveId}-${phase.directionalId}`,
          reason: 'slow_recognition',
          directionalId: phase.directionalId,
          caseId: resolved.caseId,
          caseName: resolved.name,
          subset: resolved.subset,
          mode: resolved.mode,
          direction: resolved.direction,
          setup: getAlgStartSetup(primary.moves, resolved.previewSetup),
          previewCamera: resolved.previewCamera,
          recommendedAlg: primary.moves,
          recommendedStm: primary.stm,
          actualStm: phase.stm,
          actualTimeMs: phase.durationMs,
          stmDelta: Math.max(0, stmOver),
          timeDeltaMs: 0,
          title: 'Khựng nhận diện thế này',
          descriptionLead: `Nhận diện ${phase.phase} mất ${recogSec}s (tổng ${sec}s). Cần `,
          descriptionAccent: 'luyện nhìn thế nhanh?',
          launchMode: 'drill',
        });
      } else {
        out.push({
          id: `sug-${detail.solveId}-${phase.directionalId}`,
          reason: 'too_slow',
          directionalId: phase.directionalId,
          caseId: resolved.caseId,
          caseName: resolved.name,
          subset: resolved.subset,
          mode: resolved.mode,
          direction: resolved.direction,
          setup: getAlgStartSetup(primary.moves, resolved.previewSetup),
          previewCamera: resolved.previewCamera,
          recommendedAlg: primary.moves,
          recommendedStm: primary.stm,
          actualStm: phase.stm,
          actualTimeMs: phase.durationMs,
          stmDelta: Math.max(0, stmOver),
          timeDeltaMs: 0,
          title: 'Thế này xoay hơi lâu',
          descriptionLead: `Thực thi ${phase.phase} mất ${execSec}s (tổng ${sec}s). Muốn `,
          descriptionAccent: 'drill tăng tốc không?',
          launchMode: 'drill',
        });
      }
    }
  }

  const REASON_PRIORITY: Record<SuggestionReason, number> = {
    forgot_or_wrong: 0,
    slow_recognition: 1,
    too_slow: 2,
    learn_optimal: 3,
  };

  out.sort((a, b) => {
    const pDiff = REASON_PRIORITY[a.reason] - REASON_PRIORITY[b.reason];
    if (pDiff !== 0) return pDiff;
    if (b.stmDelta !== a.stmDelta) return b.stmDelta - a.stmDelta;
    return b.timeDeltaMs - a.timeDeltaMs;
  });

  return out;
}
