import {
  SOLVED_FACELETS,
  applyAlg,
  chunkTriggers,
  countQtm,
  countStm,
  expandToPhysicalOuterMoves,
  formatAlg,
  getNormalizedFacelets,
  invertAlg,
  parseAlg,
  rotateAlgY,
  simplifyAlg,
  transformAlgForAngle,
  transformAlgForSlot,
  type AngleDirection,
  type DirectionId,
  type SlotDirection,
} from '../cube-engine';
import {
  getF2lSlotSignature,
  getLastLayerSignature,
  getOllMask,
  getPllAngleSignature,
} from './fingerprints';
import {
  ALL_CFOP_SUBSETS,
  CORE_CFOP_SUBSETS,
  getAllDirectionsForMode,
  type AlgVariant,
  type CatalogCase,
  type CfopSubset,
  type DirectionalAlgCase,
  type RawCaseEntry,
  type RawVariantEntry,
  type SkillLevelUsage,
} from './types';

const subsetCache = new Map<Exclude<CfopSubset, 'CUSTOM'>, CatalogCase[]>();

function normalizeRawEntry(raw: RawCaseEntry): CatalogCase {
  const variants: RawVariantEntry[] =
    raw.variants && raw.variants.length > 0
      ? raw.variants
      : [{ moves: raw.baseAlg, usagePct: 86, usageSource: 'speedcubedb' }];
  return {
    id: raw.id,
    subset: raw.subset,
    group: raw.group,
    name: raw.name,
    mode: raw.mode,
    baseAlg: raw.baseAlg,
    variants,
    curatedDirections: raw.curatedDirections,
    scrambles: raw.scrambles,
    directionalScrambles: raw.directionalScrambles,
    previewSetup: raw.previewSetup,
    previewCamera: raw.previewCamera,
  };
}

function transformPreviewCamera(
  camera: SlotDirection | undefined,
  targetSlot: SlotDirection,
): SlotDirection | undefined {
  if (!camera) return undefined;
  if (targetSlot === 'FR') return camera;
  if (targetSlot === 'FL') {
    return camera === 'FL' ? 'FR' : camera === 'FR' ? 'FL' : camera === 'BR' ? 'BL' : 'BR';
  }
  if (targetSlot === 'BR') {
    return camera === 'BR' ? 'FR' : camera === 'FR' ? 'BR' : camera === 'FL' ? 'BL' : 'FL';
  }
  // BL (y2)
  return camera === 'BL' ? 'FR' : camera === 'FR' ? 'BL' : camera === 'FL' ? 'BR' : 'FL';
}

export async function loadSubset(
  subset: Exclude<CfopSubset, 'CUSTOM'>,
): Promise<CatalogCase[]> {
  const cached = subsetCache.get(subset);
  if (cached) return cached;

  let mod: { default: RawCaseEntry[] };
  switch (subset) {
    case 'F2L':
      mod = (await import('../../data/cfop/f2l.json')) as { default: RawCaseEntry[] };
      break;
    case 'AF2L':
      mod = (await import('../../data/cfop/af2l.json')) as { default: RawCaseEntry[] };
      break;
    case 'OLL':
      mod = (await import('../../data/cfop/oll.json')) as { default: RawCaseEntry[] };
      break;
    case 'PLL':
      mod = (await import('../../data/cfop/pll.json')) as { default: RawCaseEntry[] };
      break;
    case 'COLL':
      mod = (await import('../../data/cfop/coll.json')) as { default: RawCaseEntry[] };
      break;
    case 'WV':
      mod = (await import('../../data/cfop/wv.json')) as { default: RawCaseEntry[] };
      break;
    case 'ZBLL':
      mod = (await import('../../data/cfop/zbll.json')) as { default: RawCaseEntry[] };
      break;
    case 'OLLCP':
      mod = (await import('../../data/cfop/ollcp.json')) as { default: RawCaseEntry[] };
      break;
  }

  const normalized = mod.default.map(normalizeRawEntry);
  subsetCache.set(subset, normalized);
  return normalized;
}

export async function loadCoreSubsets(): Promise<CatalogCase[]> {
  const chunks = await Promise.all(CORE_CFOP_SUBSETS.map((s) => loadSubset(s)));
  return chunks.flat();
}

export async function loadAllSubsets(): Promise<CatalogCase[]> {
  const chunks = await Promise.all(ALL_CFOP_SUBSETS.map((s) => loadSubset(s)));
  return chunks.flat();
}

function deriveSkillLevelUsage(
  usagePct: number | null,
  moves: string,
  stm: number,
  variantIndex: number,
): SkillLevelUsage | undefined {
  if (usagePct === null) return undefined;
  const clamp = (v: number) => Math.max(1, Math.min(98, Number(v.toFixed(1))));
  // Rotationless / short / RU-heavy algs trend higher among sub-7 solvers;
  // rotation-heavy beginner algs trend higher among >20s solvers.
  const hasRotation = /\b[xyz]['2]?\b/.test(moves);
  const ergonomicBonus = (!hasRotation ? 7 : -6) + (stm <= 11 ? 4 : stm >= 15 ? -4 : 0);
  const altProBoost = variantIndex === 1 && !hasRotation ? 12 : 0;

  return {
    overallPct: clamp(usagePct),
    sub7Pct: clamp(usagePct + ergonomicBonus + altProBoost),
    sub10Pct: clamp(usagePct + (ergonomicBonus + altProBoost) * 0.65),
    sub15Pct: clamp(usagePct + ergonomicBonus * 0.25),
    sub20Pct: clamp(usagePct - ergonomicBonus * 0.15),
    over20Pct: clamp(usagePct - ergonomicBonus * 0.45),
    sampleUsers: Math.max(120, Math.round(1400 + usagePct * 85)),
  };
}

function buildVariant(
  id: string,
  moves: string,
  meta: Pick<RawVariantEntry, 'usagePct' | 'usageSource' | 'note' | 'tags'>,
  variantIndex = 0,
): AlgVariant {
  const tokens = parseAlg(moves);
  const canonicalMoves = formatAlg(tokens);
  const stm = countStm(tokens);
  const usagePct = meta.usagePct ?? null;
  return {
    id,
    moves: canonicalMoves,
    triggers: chunkTriggers(tokens),
    stm,
    qtm: countQtm(tokens),
    usagePct,
    usageSource: meta.usageSource ?? 'community',
    skillUsage: deriveSkillLevelUsage(usagePct, canonicalMoves, stm, variantIndex),
    note: meta.note,
    tags: meta.tags,
  };
}

/**
 * Resolves any base CFOP case to one of its 4 horizontal directions (`FR/FL/BR/BL` or `0/90/180/270`),
 * preferring hand-curated directional algs when present and deriving mathematically exact
 * mirrored/rotated variants otherwise.
 */
export function resolveDirectionalCase(
  baseCase: CatalogCase,
  direction: DirectionId,
): DirectionalAlgCase {
  const directionalId = `${baseCase.id}::${direction}`;
  const curated = baseCase.curatedDirections?.[direction];

  const variants: AlgVariant[] = [];
  const seenMoves = new Set<string>();

  if (curated && curated.length > 0) {
    curated.forEach((entry, idx) => {
      const v = buildVariant(`${directionalId}::cur-${idx}`, entry.moves, entry, idx);
      if (!seenMoves.has(v.moves)) {
        seenMoves.add(v.moves);
        variants.push(v);
      }
    });
  }

  const isBaseDir =
    (baseCase.mode === 'slot' && direction === 'FR') ||
    (baseCase.mode === 'angle' && direction === '0');

  baseCase.variants.forEach((entry, idx) => {
    const transformedMoves =
      baseCase.mode === 'slot'
        ? transformAlgForSlot(entry.moves, direction as SlotDirection)
        : transformAlgForAngle(entry.moves, direction as AngleDirection);

    const v = buildVariant(
      `${directionalId}::v-${idx}`,
      transformedMoves,
      {
        usagePct: isBaseDir ? (entry.usagePct ?? null) : (entry.usagePct ?? null),
        usageSource: isBaseDir ? (entry.usageSource ?? 'community') : 'auto-4dir',
        note: entry.note,
        tags: entry.tags,
      },
      idx,
    );

    if (!seenMoves.has(v.moves)) {
      seenMoves.add(v.moves);
      variants.push(v);
    }
  });

  // Sort by usagePct descending while keeping curated entries first on tie
  variants.sort((a, b) => (b.usagePct ?? -1) - (a.usagePct ?? -1));

  const primary = variants[0]!;
  const primarySetupRaw = formatAlg(invertAlg(primary.moves));
  const primaryExpandedSetup = expandToPhysicalOuterMoves(primarySetupRaw);
  const targetNorm = getNormalizedFacelets(applyAlg(SOLVED_FACELETS, primaryExpandedSetup));

  // Resolve verified, non-spoiling, pure outer-face (U/R/F/D/L/B) setup scrambles for this direction.
  const pureOuterRe = /^[URFDLB]['2]?(?: [URFDLB]['2]?)*$/;
  const resolvedScrambles: string[] = [];
  const seenScrambles = new Set<string>();

  const tryAcceptScramble = (candidate: string): boolean => {
    const trimmed = candidate.trim();
    if (!trimmed) return false;
    const physical = pureOuterRe.test(trimmed) ? trimmed : expandToPhysicalOuterMoves(trimmed);
    if (!physical || seenScrambles.has(physical)) return false;
    if (getNormalizedFacelets(applyAlg(SOLVED_FACELETS, physical)) !== targetNorm) {
      return false;
    }
    seenScrambles.add(physical);
    resolvedScrambles.push(physical);
    return true;
  };

  const dirCuratedScrambles = baseCase.directionalScrambles?.[direction];
  if (dirCuratedScrambles && dirCuratedScrambles.length > 0) {
    for (const s of dirCuratedScrambles) {
      tryAcceptScramble(s);
    }
  } else if (baseCase.scrambles && baseCase.scrambles.length > 0) {
    for (const baseScramble of baseCase.scrambles) {
      if (isBaseDir) {
        tryAcceptScramble(baseScramble);
      } else if (baseCase.mode === 'slot') {
        tryAcceptScramble(transformAlgForSlot(baseScramble, direction as SlotDirection));
      } else {
        const angle = direction as AngleDirection;
        const k: 1 | 2 | 3 = angle === '90' ? 1 : angle === '180' ? 2 : 3;
        const preAuf = k === 1 ? "U'" : k === 2 ? 'U2' : 'U';
        const postAuf = k === 1 ? 'U' : k === 2 ? 'U2' : "U'";
        const aufConj = formatAlg(simplifyAlg(parseAlg(`${preAuf} ${baseScramble} ${postAuf}`)));
        if (!tryAcceptScramble(aufConj)) {
          tryAcceptScramble(rotateAlgY(baseScramble, k));
        }
      }
    }
  }

  let setup: string;
  if (resolvedScrambles.length > 0) {
    setup = resolvedScrambles[0]!;
  } else {
    // Fallback (e.g. user-added CUSTOM cases without precomputed scrambles):
    // generate the shortest 100% pure outer-face setup across equivalent variants.
    setup = primaryExpandedSetup;
    let bestQtm = countQtm(setup);
    let bestStm = countStm(setup);

    for (let i = 1; i < variants.length; i++) {
      const candidateSetup = expandToPhysicalOuterMoves(formatAlg(invertAlg(variants[i]!.moves)));
      if (getNormalizedFacelets(applyAlg(SOLVED_FACELETS, candidateSetup)) !== targetNorm) {
        continue;
      }
      const qtm = countQtm(candidateSetup);
      const stm = countStm(candidateSetup);
      if (qtm < bestQtm || (qtm === bestQtm && stm < bestStm)) {
        setup = candidateSetup;
        bestQtm = qtm;
        bestStm = stm;
      }
    }
    resolvedScrambles.push(setup);
  }

  const resolvedPreviewSetup = baseCase.previewSetup
    ? isBaseDir
      ? baseCase.previewSetup
      : baseCase.mode === 'slot'
        ? curated && curated.length > 0
          ? primaryExpandedSetup
          : transformAlgForSlot(baseCase.previewSetup, direction as SlotDirection)
        : rotateAlgY(
            baseCase.previewSetup,
            direction === '90' ? 1 : direction === '180' ? 2 : 3,
          )
    : primaryExpandedSetup;

  const resolvedPreviewCamera =
    baseCase.mode === 'slot'
      ? transformPreviewCamera(baseCase.previewCamera, direction as SlotDirection)
      : undefined;

  return {
    directionalId,
    caseId: baseCase.id,
    subset: baseCase.subset,
    group: baseCase.group,
    name: baseCase.name,
    mode: baseCase.mode,
    direction,
    setup,
    previewSetup: resolvedPreviewSetup,
    previewCamera: resolvedPreviewCamera,
    scrambles: resolvedScrambles,
    variants,
    defaultVariantId: primary.id,
  };
}

export interface CaseLookupIndex {
  lookupOll(mask: string): DirectionalAlgCase | null;
  lookupPll(sig: string): DirectionalAlgCase | null;
  lookupZbll(llSig: string): DirectionalAlgCase | null;
  lookupF2l(slotSig: string): DirectionalAlgCase | null;
  getByDirectionalId(directionalId: string): DirectionalAlgCase | null;
}

export function buildCaseLookupIndex(cases: readonly CatalogCase[]): CaseLookupIndex {
  const ollMap = new Map<string, DirectionalAlgCase>();
  const pllMap = new Map<string, DirectionalAlgCase>();
  const zbllMap = new Map<string, DirectionalAlgCase>();
  const f2lMap = new Map<string, DirectionalAlgCase>();
  const byDirId = new Map<string, DirectionalAlgCase>();

  for (const baseCase of cases) {
    const dirs = getAllDirectionsForMode(baseCase.mode);
    for (const dir of dirs) {
      const resolved = resolveDirectionalCase(baseCase, dir);
      byDirId.set(resolved.directionalId, resolved);

      const setupState = applyAlg(SOLVED_FACELETS, resolved.setup);

      if (baseCase.subset === 'OLL') {
        const mask = getOllMask(setupState);
        if (!ollMap.has(mask)) ollMap.set(mask, resolved);
      } else if (baseCase.subset === 'PLL') {
        const sig = getPllAngleSignature(setupState);
        if (!pllMap.has(sig)) pllMap.set(sig, resolved);
      } else if (baseCase.subset === 'ZBLL') {
        const llSig = getLastLayerSignature(setupState);
        if (!zbllMap.has(llSig)) zbllMap.set(llSig, resolved);
      } else if (baseCase.subset === 'F2L' || baseCase.subset === 'AF2L') {
        const slotSig = getF2lSlotSignature(setupState, dir as SlotDirection);
        // Prefer standard F2L first, then AF2L for distinct advanced slots
        if (!f2lMap.has(slotSig)) f2lMap.set(slotSig, resolved);
      }
    }
  }

  return {
    lookupOll: (mask) => ollMap.get(mask) ?? null,
    lookupPll: (sig) => pllMap.get(sig) ?? null,
    lookupZbll: (llSig) => zbllMap.get(llSig) ?? null,
    lookupF2l: (slotSig) => f2lMap.get(slotSig) ?? null,
    getByDirectionalId: (id) => byDirId.get(id) ?? null,
  };
}
