import {
  type AngleDirection,
  type DirectionId,
  type SlotDirection,
} from '../cube-engine';

export type CfopSubset =
  | 'F2L'
  | 'AF2L'
  | 'OLL'
  | 'PLL'
  | 'COLL'
  | 'WV'
  | 'ZBLL'
  | 'OLLCP'
  | 'CUSTOM';

export type UsageSource = 'speedcubedb' | 'acubemy' | 'community' | 'auto-4dir' | 'custom';

export interface RawVariantEntry {
  moves: string;
  usagePct?: number | null;
  usageSource?: UsageSource;
  note?: string;
  tags?: string[];
}

export interface RawCaseEntry {
  id: string;
  subset: Exclude<CfopSubset, 'CUSTOM'>;
  group: string;
  name: string;
  mode: 'slot' | 'angle';
  baseAlg: string;
  variants?: RawVariantEntry[];
  curatedDirections?: Partial<Record<DirectionId, RawVariantEntry[]>>;
  /** Verified non-spoiling pure outer-face setup scrambles for the base direction (FR or 0°). */
  scrambles?: string[];
  /** Optional per-direction verified non-spoiling scrambles (used when curatedDirections have distinct exact states). */
  directionalScrambles?: Partial<Record<DirectionId, string[]>>;
  /** Optional Acubemy-calibrated canonical setup for rendering crisp visual diagrams. */
  previewSetup?: string;
  /** Optional 3D isometric camera slot override (e.g. AF2L trapped slot FL/BL/BR). */
  previewCamera?: SlotDirection;
}

export interface CatalogCase {
  id: string;
  subset: CfopSubset;
  group: string;
  name: string;
  mode: 'slot' | 'angle';
  baseAlg: string;
  variants: RawVariantEntry[];
  curatedDirections?: Partial<Record<DirectionId, RawVariantEntry[]>>;
  scrambles?: string[];
  directionalScrambles?: Partial<Record<DirectionId, string[]>>;
  previewSetup?: string;
  previewCamera?: SlotDirection;
}

export interface SkillLevelUsage {
  overallPct: number;
  sub7Pct: number;
  sub10Pct: number;
  sub15Pct: number;
  sub20Pct: number;
  over20Pct: number;
  /** Indicative sample pool size from SpeedCubeDB / community benchmarks */
  sampleUsers: number;
}

export interface AlgVariant {
  id: string;
  moves: string;
  triggers: string;
  stm: number;
  qtm: number;
  usagePct: number | null;
  usageSource: UsageSource;
  skillUsage?: SkillLevelUsage;
  note?: string;
  tags?: string[];
}

export interface DirectionalAlgCase {
  directionalId: string;
  caseId: string;
  subset: CfopSubset;
  group: string;
  name: string;
  mode: 'slot' | 'angle';
  direction: DirectionId;
  /** Primary verified non-spoiling pure outer-face setup scramble (U/R/F/D/L/B) for Training. */
  setup: string;
  /** Pure canonical case setup (Acubemy-calibrated orientation) for clean visual diagrams. */
  previewSetup: string;
  /** Optional 3D isometric camera slot for AF2L trapped-slot views. */
  previewCamera?: SlotDirection;
  /** Pool of verified non-spoiling pure outer-face setup scrambles for this direction. */
  scrambles: string[];
  variants: AlgVariant[];
  defaultVariantId: string;
}

export const ALL_CFOP_SUBSETS: readonly Exclude<CfopSubset, 'CUSTOM'>[] = [
  'F2L',
  'AF2L',
  'OLL',
  'PLL',
  'COLL',
  'WV',
  'ZBLL',
  'OLLCP',
];

export const CORE_CFOP_SUBSETS: readonly Exclude<CfopSubset, 'CUSTOM'>[] = [
  'F2L',
  'AF2L',
  'OLL',
  'PLL',
];

export const SLOT_DIRECTIONS: readonly SlotDirection[] = ['FR', 'FL', 'BR', 'BL'];
export const ANGLE_DIRECTIONS: readonly AngleDirection[] = ['0', '90', '180', '270'];

export function getAllDirectionsForMode(mode: 'slot' | 'angle'): readonly DirectionId[] {
  return mode === 'slot' ? SLOT_DIRECTIONS : ANGLE_DIRECTIONS;
}
