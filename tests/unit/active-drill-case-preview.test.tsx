import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  SOLVED_FACELETS,
  applyAlg,
  applyMove,
  expandToPhysicalOuterMoves,
  parseAlg,
} from '../../src/modules/cube-engine';
import { loadCoreSubsets } from '../../src/modules/alg-catalog';
import { buildTrainingDeckFromIds } from '../../src/modules/srs-training';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';
import { useTrainingStore } from '../../src/features/training/useTrainingStore';
import { ActiveDrillView } from '../../src/features/training/ActiveDrillView';

const dbs: TrainerDb[] = [];

function freshDb(name: string): TrainerDb {
  const db = createTrainerDb(`active-drill-preview-${name}-${Date.now()}-${Math.random()}`);
  dbs.push(db);
  return db;
}

afterEach(async () => {
  cleanup();
  useTrainingStore.getState().exitSession();
  await useAppStore.getState().disconnectSmartCube();
  while (dbs.length > 0) {
    const db = dbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('ActiveDrillView recognition case preview', () => {
  it('renders isometric CaseSvgPreview for AF2L 33 [FL] during setup and post-rep result card', async () => {
    const db = freshDb('af2l-33-fl');
    await useAppStore.getState().init(db);

    const cases = await loadCoreSubsets();
    const deck = buildTrainingDeckFromIds({
      cases,
      directionalIds: ['AF2L-33::FL'],
      prefs: [],
      srsCards: [],
    });
    expect(deck).toHaveLength(1);

    useTrainingStore.getState().startDirectDeck(deck, 'learn', { queueMode: 'random' });
    render(<ActiveDrillView />);

    const previewCard = screen.getByTestId('training-case-preview');
    expect(within(previewCard).getByText('AF2L 33')).toBeTruthy();
    expect(within(previewCard).getByText('FL')).toBeTruthy();
    const svg = previewCard.querySelector('svg');
    expect(svg).toBeTruthy();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 100 100');
    expect(svg?.querySelectorAll('path').length).toBe(27);

    // Execute the full rep end-to-end so ActiveDrillView enters the exact post-rep result state
    const store = useTrainingStore.getState();
    const item = store.deck[0]!;
    const setupAlg = store.repState!.activeSetupScramble;
    store.skipSetup();
    let facelets = applyAlg(SOLVED_FACELETS, setupAlg);
    const execTokens = parseAlg(expandToPhysicalOuterMoves(item.selectedMoves));
    let ts = Date.now() + 500;
    for (const tok of execTokens) {
      const m = tok.amount === 2 ? `${tok.base}2` : tok.amount === 3 ? `${tok.base}'` : tok.base;
      facelets = applyMove(facelets, m);
      await useTrainingStore.getState().processCubeMove(m, facelets, ts);
      ts += 60;
    }

    await waitFor(() => {
      expect(screen.getByTestId('rep-result-card')).toBeTruthy();
    });

    // Recognition diagram stays crisply visible right alongside solved 3D cube in result phase
    const resultPreview = screen.getByTestId('training-case-preview');
    expect(resultPreview.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 100 100');
    expect(resultPreview.querySelectorAll('svg path').length).toBe(27);

    // Saved algorithm strip appears cleanly inside rep-result-card
    const resultAlg = screen.getByTestId('rep-result-alg');
    expect(within(resultAlg).getByText(`${item.selectedStm} STM`)).toBeTruthy();
  });

  it('masks recognition preview during Blind ready phase until revealed, and renders previews in case switcher', async () => {
    const db = freshDb('blind-oll-pll');
    await useAppStore.getState().init(db);

    const cases = await loadCoreSubsets();
    const oll21 = cases.find((c) => c.subset === 'OLL' && c.name === 'OLL 21')!;
    const tPerm = cases.find((c) => c.subset === 'PLL' && c.name === 'T perm')!;
    const deck = buildTrainingDeckFromIds({
      cases,
      directionalIds: [`${oll21.id}::0`, `${tPerm.id}::0`],
      prefs: [],
      srsCards: [],
    });
    expect(deck).toHaveLength(2);

    useTrainingStore.getState().startDirectDeck(deck, 'drill', { queueMode: 'loop' });
    render(<ActiveDrillView />);

    // During setup phase even in Blind mode, diagram is visible so user sees target case
    let preview = screen.getByTestId('training-case-preview');
    expect(preview.querySelector('svg')?.getAttribute('viewBox')).toBe('-0.88 -0.88 1.76 1.76');

    // Skip setup -> enters Blind ready phase -> diagram masks cleanly to protect blind recall
    fireEvent.click(screen.getByText('Đã setup xong'));
    const revealBtn = screen.getByTestId('training-case-preview-reveal');
    expect(revealBtn).toBeTruthy();

    // Tapping reveal toggles hint and shows the 2D OLL diagram immediately
    fireEvent.click(revealBtn);
    preview = screen.getByTestId('training-case-preview');
    expect(preview.querySelector('svg')?.getAttribute('viewBox')).toBe('-0.88 -0.88 1.76 1.76');

    // Opening the case switcher dropdown shows SVG previews for every case in the deck
    fireEvent.click(screen.getByTestId('case-switcher-btn'));
    const menu = screen.getByTestId('case-switcher-menu');
    const menuSvgs = menu.querySelectorAll('svg[viewBox="-0.88 -0.88 1.76 1.76"]');
    expect(menuSvgs.length).toBe(2);
  });

  it('renders F perm [0°] recognition card in the exact starting U orientation matching its executable alg (Red bar on LEFT, Green-Blue-Orange on FRONT)', async () => {
    const db = freshDb('f-perm-orientation');
    await useAppStore.getState().init(db);

    const cases = await loadCoreSubsets();
    const fPerm = cases.find((c) => c.subset === 'PLL' && /F perm/i.test(c.name))!;
    const deck = buildTrainingDeckFromIds({
      cases,
      directionalIds: [`${fPerm.id}::0`],
      prefs: [],
      srsCards: [],
    });
    expect(deck).toHaveLength(1);

    useTrainingStore.getState().startDirectDeck(deck, 'learn', { queueMode: 'random' });
    render(<ActiveDrillView />);

    const preview = screen.getByTestId('training-case-preview');
    const polygons = Array.from(preview.querySelectorAll('svg polygon'));
    // CaseSvgPreview polygon order: 0..2 = Top(Back), 3..5 = Bottom(Front), 6..8 = Left, 9..11 = Right
    expect(polygons).toHaveLength(12);
    const botFrontFills = polygons.slice(3, 6).map((p) => p.getAttribute('fill'));
    const leftFills = polygons.slice(6, 9).map((p) => p.getAttribute('fill'));

    // Exact starting state of R' U' F' (R U R' U') R' F R2 U' (R' U' R) U (R' U R):
    // Red 3-bar on LEFT, Green-Blue-Orange on FRONT!
    expect(leftFills).toEqual(['#EB4242', '#EB4242', '#EB4242']);
    expect(botFrontFills).toEqual(['#1ABE57', '#3D7CE0', '#FF801F']);
  });
});
