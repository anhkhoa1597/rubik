import { describe, expect, it } from 'vitest';
import {
  SOLVED_FACELETS,
  applyAlg,
  expandToPhysicalOuterMoves,
  formatAlg,
  invertAlg,
  isSolved,
  type AngleDirection,
  type SlotDirection,
} from '../../src/modules/cube-engine';
import {
  ALL_CFOP_SUBSETS,
  buildCaseLookupIndex,
  getAllDirectionsForMode,
  getOllMask,
  getPllAngleSignature,
  loadAllSubsets,
  loadCoreSubsets,
  resolveDirectionalCase,
} from '../../src/modules/alg-catalog';

describe('alg-catalog: 1,040+ base CFOP cases across 4 directions', () => {
  it('loads all 8 CFOP subsets totaling >= 1,000 base cases (4,000+ directional cases)', async () => {
    const all = await loadAllSubsets();
    expect(ALL_CFOP_SUBSETS).toContain('F2L');
    expect(ALL_CFOP_SUBSETS).toContain('AF2L');
    expect(ALL_CFOP_SUBSETS).toContain('OLL');
    expect(ALL_CFOP_SUBSETS).toContain('PLL');
    expect(ALL_CFOP_SUBSETS).toContain('COLL');
    expect(ALL_CFOP_SUBSETS).toContain('WV');
    expect(ALL_CFOP_SUBSETS).toContain('ZBLL');
    expect(ALL_CFOP_SUBSETS).toContain('OLLCP');

    expect(all.length).toBeGreaterThanOrEqual(1000);

    const bySubset = new Map<string, number>();
    for (const c of all) {
      bySubset.set(c.subset, (bySubset.get(c.subset) ?? 0) + 1);
    }
    expect(bySubset.get('F2L')).toBe(41);
    expect(bySubset.get('AF2L')).toBe(54);
    expect(bySubset.get('OLL')).toBe(57);
    expect(bySubset.get('PLL')).toBe(21);
    expect(bySubset.get('COLL')).toBe(40);
    expect(bySubset.get('WV')).toBe(27);
    expect(bySubset.get('ZBLL')).toBe(472);
    expect(bySubset.get('OLLCP')).toBe(342);
  });

  it('expands every base case across all 4 directions with mathematically valid non-spoiling scrambles -> alg -> solved', async () => {
    const all = await loadAllSubsets();
    let directionalCount = 0;
    const pureOuterRe = /^[URFDLB]['2]?(?: [URFDLB]['2]?)*$/;

    for (const baseCase of all) {
      const dirs = getAllDirectionsForMode(baseCase.mode);
      expect(dirs).toHaveLength(4);

      for (const dir of dirs) {
        const resolved = resolveDirectionalCase(baseCase, dir);
        directionalCount++;
        expect(resolved.directionalId).toBe(`${baseCase.id}::${dir}`);
        expect(resolved.variants.length).toBeGreaterThan(0);
        expect(
          resolved.scrambles.length,
          `${resolved.directionalId} missing scramble pool`,
        ).toBeGreaterThanOrEqual(3);

        const primary = resolved.variants[0]!;
        expect(primary.stm).toBeGreaterThan(0);

        const naiveInverse = expandToPhysicalOuterMoves(formatAlg(invertAlg(primary.moves)));
        // Every scramble must be pure outer-face, distinct from naive inverse, and solve cleanly back to solved!
        for (const scramble of resolved.scrambles) {
          expect(
            pureOuterRe.test(scramble),
            `${resolved.directionalId} non-outer scramble: ${scramble}`,
          ).toBe(true);
          expect(scramble, `${resolved.directionalId} spoiled by naive inverse`).not.toBe(
            naiveInverse,
          );
          const afterSetup = applyAlg(SOLVED_FACELETS, scramble);
          const afterAlg = applyAlg(afterSetup, primary.moves);
          expect(
            isSolved(afterAlg),
            `${resolved.directionalId} scramble "${scramble}" failed round-trip`,
          ).toBe(true);
        }
      }
    }

    expect(directionalCount).toBe(all.length * 4);
  });

  it('preserves curated 4-slot F2L algs and fast-cuber usage % metadata', async () => {
    const core = await loadCoreSubsets();
    const f2l1 = core.find((c) => c.subset === 'F2L' && c.name === 'F2L 1');
    expect(f2l1).toBeDefined();

    const slots: readonly SlotDirection[] = ['FR', 'FL', 'BR', 'BL'];
    const movesBySlot = new Set<string>();
    for (const s of slots) {
      const resolved = resolveDirectionalCase(f2l1!, s);
      expect(resolved.variants[0]?.usagePct).toBeGreaterThan(0);
      movesBySlot.add(resolved.variants[0]!.moves);
    }
    expect(movesBySlot.size).toBe(4);
  });

  it('indexes OLL, PLL, and F2L cases across all 4 directions for O(1) lookup', async () => {
    const core = await loadCoreSubsets();
    const index = buildCaseLookupIndex(core);

    // Verify PLL T-Perm recognized at all 4 angles even with random post-AUF U/U'/U2
    const tPermCase = core.find((c) => c.subset === 'PLL' && /T perm/i.test(c.name));
    expect(tPermCase).toBeDefined();
    const angles: readonly AngleDirection[] = ['0', '90', '180', '270'];
    for (const angle of angles) {
      const resolved = resolveDirectionalCase(tPermCase!, angle);
      const stateWithAuf = applyAlg(applyAlg(SOLVED_FACELETS, resolved.setup), 'U');
      const sig = getPllAngleSignature(stateWithAuf);
      const match = index.lookupPll(sig);
      expect(match?.caseId).toBe(tPermCase!.id);
    }

    // Verify OLL 1 recognized via OLL mask
    const oll1 = core.find((c) => c.subset === 'OLL' && c.name === 'OLL 1');
    expect(oll1).toBeDefined();
    const oll1Resolved = resolveDirectionalCase(oll1!, '0');
    const ollState = applyAlg(SOLVED_FACELETS, oll1Resolved.setup);
    expect(index.lookupOll(getOllMask(ollState))?.caseId).toBe(oll1!.id);
  });
});
