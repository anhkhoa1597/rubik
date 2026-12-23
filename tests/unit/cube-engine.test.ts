import { describe, expect, it } from 'vitest';
import {
  SOLVED_FACELETS,
  applyAlg,
  applyMove,
  chunkTriggers,
  countQtm,
  countStm,
  createSolvedState,
  formatAlg,
  getNormalizedFacelets,
  invertAlg,
  isSolved,
  mirrorAlgFB,
  mirrorAlgLR,
  parseAlg,
  rotateAlgY,
  simplifyAlg,
  stripAuf,
  transformAlgForAngle,
  transformAlgForSlot,
} from '../../src/modules/cube-engine';

describe('cube-engine: 3x3x3 state math', () => {
  it('starts in solved identity state with 54 facelets', () => {
    const state = createSolvedState();
    expect(state).toBe(SOLVED_FACELETS);
    expect(state).toHaveLength(54);
    expect(isSolved(state)).toBe(true);
  });

  it('satisfies order-4 identity for every single face, wide, slice, and rotation move', () => {
    const singleMoves = [
      'U', 'R', 'F', 'D', 'L', 'B',
      'u', 'r', 'f', 'd', 'l', 'b',
      'M', 'E', 'S',
      'x', 'y', 'z',
    ];
    for (const move of singleMoves) {
      let state = createSolvedState();
      for (let i = 0; i < 4; i++) {
        state = applyMove(state, move);
      }
      expect(state, `${move}^4 should equal exact identity`).toBe(SOLVED_FACELETS);
    }
  });

  it('matches standard WCA wide and slice move definitions exactly', () => {
    // r (Rw) === L x
    expect(applyAlg(SOLVED_FACELETS, 'r')).toBe(applyAlg(SOLVED_FACELETS, 'L x'));
    expect(applyAlg(SOLVED_FACELETS, 'Rw')).toBe(applyAlg(SOLVED_FACELETS, 'L x'));
    // l (Lw) === R x'
    expect(applyAlg(SOLVED_FACELETS, 'l')).toBe(applyAlg(SOLVED_FACELETS, "R x'"));
    // u (Uw) === D y
    expect(applyAlg(SOLVED_FACELETS, 'u')).toBe(applyAlg(SOLVED_FACELETS, 'D y'));
    // d (Dw) === U y'
    expect(applyAlg(SOLVED_FACELETS, 'd')).toBe(applyAlg(SOLVED_FACELETS, "U y'"));
    // f (Fw) === B z
    expect(applyAlg(SOLVED_FACELETS, 'f')).toBe(applyAlg(SOLVED_FACELETS, 'B z'));
    // b (Bw) === F z'
    expect(applyAlg(SOLVED_FACELETS, 'b')).toBe(applyAlg(SOLVED_FACELETS, "F z'"));
    // M === L' R x'
    expect(applyAlg(SOLVED_FACELETS, 'M')).toBe(applyAlg(SOLVED_FACELETS, "L' R x'"));
    // E === D' U y'
    expect(applyAlg(SOLVED_FACELETS, 'E')).toBe(applyAlg(SOLVED_FACELETS, "D' U y'"));
    // S === F' B z
    expect(applyAlg(SOLVED_FACELETS, 'S')).toBe(applyAlg(SOLVED_FACELETS, "F' B z"));
  });

  it('verifies well-known CFOP algorithms and orders', () => {
    // Sexy move order 6
    const sixSexy = applyAlg(SOLVED_FACELETS, "R U R' U' ".repeat(6));
    expect(sixSexy).toBe(SOLVED_FACELETS);

    // T-Perm is an involution (order 2)
    const tPerm = "R U R' U' R' F R2 U' R' U' R U R' F'";
    const afterOne = applyAlg(SOLVED_FACELETS, tPerm);
    expect(isSolved(afterOne)).toBe(false);
    expect(applyAlg(afterOne, tPerm)).toBe(SOLVED_FACELETS);

    // H-Perm using M slices is an involution (order 2) and solves back to identity
    const hPerm = 'M2 U M2 U2 M2 U M2';
    const afterH = applyAlg(SOLVED_FACELETS, hPerm);
    expect(isSolved(afterH)).toBe(false);
    expect(applyAlg(afterH, hPerm)).toBe(SOLVED_FACELETS);

    // Sune order 6
    const sune = "R U R' U R U2 R'";
    expect(applyAlg(SOLVED_FACELETS, `${sune} `.repeat(6))).toBe(SOLVED_FACELETS);
  });

  it('recognizes rotated solved cubes and normalizes orientation to White-U / Green-F', () => {
    const rotated = applyAlg(SOLVED_FACELETS, "x y' z2");
    expect(isSolved(rotated)).toBe(true);
    expect(getNormalizedFacelets(rotated)).toBe(SOLVED_FACELETS);

    // A T-perm executed after a y rotation normalizes to a y-conjugated T-perm
    const tPerm = "R U R' U' R' F R2 U' R' U' R U R' F'";
    const s1 = getNormalizedFacelets(applyAlg(SOLVED_FACELETS, `y ${tPerm}`));
    const s2 = getNormalizedFacelets(applyAlg(SOLVED_FACELETS, `y ${tPerm} y'`));
    expect(s1).toBe(s2);
  });
});

describe('cube-engine: alg parser, metrics, simplify, and trigger chunking', () => {
  it('parses, inverts, and formats WCA notation cleanly', () => {
    const tokens = parseAlg("(R U R' U') (R' F R2 U') Rw2' M'");
    expect(formatAlg(tokens)).toBe("R U R' U' R' F R2 U' r2 M'");

    const alg = "R U R' U' R' F R2 U' R' U' R U R' F'";
    const inv = formatAlg(invertAlg(alg));
    expect(applyAlg(applyAlg(SOLVED_FACELETS, alg), inv)).toBe(SOLVED_FACELETS);
  });

  it('computes STM (excluding rotations) and QTM accurately', () => {
    expect(countStm("y R U R' U'")).toBe(4);
    expect(countStm('M2 U M2 U2 M2 U M2')).toBe(7);
    expect(countQtm("R U2 R'")).toBe(4);
    expect(countQtm("x y' z2")).toBe(0);
    expect(countQtm('M U M2')).toBe(7); // M=2, U=1, M2=4
  });

  it('simplifies redundant consecutive turns and strips leading/trailing AUF', () => {
    expect(formatAlg(simplifyAlg(parseAlg("R R' U U U' F2 F2 L")))).toBe('U L');
    expect(formatAlg(stripAuf(parseAlg("U2 R U R' U' U'")))).toBe("R U R'");
  });

  it('chunks common fingertrick triggers for Learn mode display', () => {
    expect(chunkTriggers("R U R' U' R' F R F'")).toBe("(R U R' U') (R' F R F')");
    expect(chunkTriggers("R U R' U R U2 R'")).toBe("(R U R') U (R U2 R')");
    expect(chunkTriggers("R U2 R' U' R U' R'")).toBe("(R U2 R' U') (R U' R')");
  });
});

describe('cube-engine: 4-direction transforms (F2L/AF2L slots & LL angles)', () => {
  it('transforms F2L FR algorithms accurately into FL, BR, and BL slots', () => {
    // Classic F2L basic insert & split-pair cases for FR
    expect(mirrorAlgLR("R U R'")).toBe("L' U' L");
    expect(mirrorAlgFB("R U R'")).toBe("R' U' R");
    expect(rotateAlgY("R U R'", 2)).toBe("L U L'");

    // Sledgehammer insert for all 4 slots: setup = inverse(transformedAlg), applying alg returns to SOLVED
    const frAlg = "U R U' R' U' F' U F";
    const slots = ['FR', 'FL', 'BR', 'BL'] as const;
    const states = new Set<string>();
    for (const slot of slots) {
      const slotAlg = transformAlgForSlot(frAlg, slot);
      const slotSetup = formatAlg(invertAlg(slotAlg));
      const scrambled = applyAlg(SOLVED_FACELETS, slotSetup);
      states.add(scrambled);
      expect(applyAlg(scrambled, slotAlg), `slot ${slot} alg must solve its own setup`).toBe(
        SOLVED_FACELETS,
      );
      // Verify bottom cross (D face edges D1,D3,D5,D7 and adjacent lower-center edges) stays solved after setup
      expect(scrambled[28]).toBe('D');
      expect(scrambled[30]).toBe('D');
      expect(scrambled[32]).toBe('D');
      expect(scrambled[34]).toBe('D');
    }
    // All 4 slot setups must produce 4 distinct cube states!
    expect(states.size).toBe(4);
  });

  it('transforms Last Layer (OLL/PLL/ZBLL) algorithms across all 4 horizontal angles (0, 90, 180, 270)', () => {
    const oll24 = "r U R' U' r' F R F'";
    const angles = ['0', '90', '180', '270'] as const;
    const setups = new Set<string>();
    for (const angle of angles) {
      const angleAlg = transformAlgForAngle(oll24, angle);
      const setup = formatAlg(invertAlg(angleAlg));
      const state = getNormalizedFacelets(applyAlg(SOLVED_FACELETS, setup));
      setups.add(state);
      // Applying angleAlg solves the angle setup cleanly (up to cube rotation)
      expect(isSolved(applyAlg(applyAlg(SOLVED_FACELETS, setup), angleAlg))).toBe(true);
    }
    expect(setups.size).toBe(4);

    // Verify y-conjugation law on T-Perm: rotateAlgY(alg, 1) matches y' + alg + y
    const tPerm = "R U R' U' R' F R2 U' R' U' R U R' F'";
    const t90 = transformAlgForAngle(tPerm, '90');
    expect(getNormalizedFacelets(applyAlg(SOLVED_FACELETS, t90))).toBe(
      getNormalizedFacelets(applyAlg(SOLVED_FACELETS, `y' ${tPerm} y`)),
    );
  });
});
