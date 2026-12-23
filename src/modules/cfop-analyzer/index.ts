export {
  type AnalyzeSolveInput,
  type AnalyzeSolveResult,
  type ExtendedPhaseBreakdown,
  type HabitVerdictInput,
  type HabitVerdictResult,
  type PhaseSplitInput,
  type PhaseSplitResult,
  type SavedAlgTarget,
} from './types';

export {
  applyHabitFindingsToSrs,
  evaluateHabitVerdict,
  isEquivalentExecutedAlg,
} from './habitBreaker';

export {
  analyzeSolveWithHabits,
  computeFluencyPct,
  splitCfopPhases,
} from './phaseSplitter';

export {
  computeCfopInsights,
  type CfopInsightsReport,
  type MajorCfopStage,
  type StageSplitSummary,
  type TpsCurvePoint,
} from './insights';

export {
  extractPostSolveSuggestions,
  type ExtractSuggestionsOptions,
  type PostSolveSuggestion,
  type SuggestionReason,
} from './suggestions';
