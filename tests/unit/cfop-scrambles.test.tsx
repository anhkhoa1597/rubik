import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  CFOP_SCRAMBLE_PRESETS,
  SOLVED_FACELETS,
  applyAlg,
  generateCfopScramble,
  relabelFaceletsZ2,
  validateScramble333,
} from '../../src/modules/cube-engine';
import {
  SLOT_DIRECTIONS,
  isCrossSolvedOnD,
  isF2lSlotSolved,
  isLastLayerSolvedModuloAuf,
  isOllSolvedOnU,
} from '../../src/modules/alg-catalog';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';
import { PlaygroundPage } from '../../src/features/playground/PlaygroundPage';

const dbs: TrainerDb[] = [];

function freshDb(name: string): TrainerDb {
  const db = createTrainerDb(`cfop-scrambles-${name}-${Date.now()}-${Math.random()}`);
  dbs.push(db);
  return db;
}

afterEach(async () => {
  cleanup();
  await useAppStore.getState().disconnectSmartCube();
  useAppStore.setState({ route: 'playground', routeHistory: [], backHandlers: [] });
  while (dbs.length > 0) {
    const db = dbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('CFOP Playground scramble presets (csTimer-style)', () => {
  it('generates mathematically valid random-state scrambles for all 15 CFOP presets', async () => {
    expect(CFOP_SCRAMBLE_PRESETS[0]?.id).toBe('wca');
    expect(CFOP_SCRAMBLE_PRESETS).toHaveLength(15);

    const checkEo = (f: string) =>
      f[1] === f[4] && f[3] === f[4] && f[5] === f[4] && f[7] === f[4];

    for (const meta of CFOP_SCRAMBLE_PRESETS) {
      const sc = await generateCfopScramble({ preset: meta.id, crossColorMode: 'white' });
      expect(validateScramble333(sc)).toBe(true);

      // Apply on WCA/GAN i4 physical cube (White=U), then flip z2 to White-bottom / Yellow-top CFOP frame
      const cfop = relabelFaceletsZ2(applyAlg(SOLVED_FACELETS, sc));
      const solvedSlots = SLOT_DIRECTIONS.filter((s) => isF2lSlotSolved(cfop, s));

      if (meta.id === 'cross_solved') {
        expect(isCrossSolvedOnD(cfop)).toBe(true);
      } else if (
        meta.id === 'last_slot_ll' ||
        meta.id === 'zbls' ||
        meta.id === 'wvls' ||
        meta.id === 'vls'
      ) {
        expect(isCrossSolvedOnD(cfop)).toBe(true);
        expect(solvedSlots).toEqual(expect.arrayContaining(['FL', 'BR', 'BL']));
        if (meta.id === 'wvls') {
          const afterInsert = applyAlg(cfop, "R U' R'");
          expect(SLOT_DIRECTIONS.every((s) => isF2lSlotSolved(afterInsert, s))).toBe(true);
          expect(checkEo(afterInsert)).toBe(true);
        }
      } else if (
        meta.id === 'last_layer' ||
        meta.id === 'oll' ||
        meta.id === 'pll' ||
        meta.id === 'zbll' ||
        meta.id === 'coll' ||
        meta.id === 'ell' ||
        meta.id === '2gll'
      ) {
        expect(isCrossSolvedOnD(cfop)).toBe(true);
        expect(solvedSlots).toHaveLength(4);
        if (meta.id === 'oll') {
          expect(isOllSolvedOnU(cfop)).toBe(false);
        }
        if (meta.id === 'pll') {
          expect(isOllSolvedOnU(cfop)).toBe(true);
          expect(isLastLayerSolvedModuloAuf(cfop)).toBe(false);
        }
        if (meta.id === 'zbll' || meta.id === 'coll' || meta.id === '2gll') {
          expect(checkEo(cfop)).toBe(true);
        }
      }
    }
  }, 25000);

  it('defaults Playground preset pill to WCA, opens csTimer-style preset list, persists selection, and generates matching scramble', async () => {
    const db = freshDb('ui');
    await useAppStore.getState().init(db);

    render(<PlaygroundPage />);

    const presetBtn = screen.getByTestId('scramble-preset-btn');
    expect(presetBtn.textContent).toContain('WCA');

    // Open dropdown and verify WCA + Cross solved + PLL options exist
    fireEvent.click(presetBtn);
    expect(screen.getByTestId('scramble-preset-menu')).toBeTruthy();
    expect(screen.getByTestId('scramble-preset-option-wca')).toBeTruthy();
    expect(screen.getByTestId('scramble-preset-option-cross_solved')).toBeTruthy();
    expect(screen.getByTestId('scramble-preset-option-pll')).toBeTruthy();

    // Select PLL -> updates pill, persists on active session, and produces a valid PLL scramble!
    fireEvent.click(screen.getByTestId('scramble-preset-option-pll'));

    await waitFor(
      () => {
        expect(screen.getByTestId('scramble-preset-btn').textContent).toContain('PLL');
        const state = useAppStore.getState();
        const activeSess = state.sessions.find((s) => s.id === state.activeSessionId);
        expect(activeSess?.scramblePreset).toBe('pll');
        const cfop = relabelFaceletsZ2(applyAlg(SOLVED_FACELETS, state.scramble));
        expect(isCrossSolvedOnD(cfop)).toBe(true);
        expect(SLOT_DIRECTIONS.every((s) => isF2lSlotSolved(cfop, s))).toBe(true);
        expect(isOllSolvedOnU(cfop)).toBe(true);
      },
      { timeout: 8000 },
    );
  }, 20000);
});
