import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MockGanCubeClient } from '../../src/modules/gan-ble';
import { createTrainerDb, type TrainerDb } from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';
import { useTrainingStore } from '../../src/features/training/useTrainingStore';
import { TrainingPage } from '../../src/features/training/TrainingPage';
import { SettingsPage } from '../../src/features/settings/SettingsPage';

const dbs: TrainerDb[] = [];

function freshDb(name: string): TrainerDb {
  const db = createTrainerDb(`l4-back-${name}-${Date.now()}-${Math.random()}`);
  dbs.push(db);
  return db;
}

function spinL4(mock: MockGanCubeClient, startMs: number, direction: 1 | -1 = 1, isTraining = false) {
  // In Training (Yellow-top), user's physical left face maps via z2 (`L` -> physical GAN `R`)
  const physFace = isTraining ? 'R' : 'L';
  for (let i = 0; i < 4; i++) {
    mock.emitQuarterMove(physFace, direction, startMs + i * 100);
  }
}

afterEach(async () => {
  cleanup();
  useTrainingStore.getState().exitSession();
  await useAppStore.getState().disconnectSmartCube();
  useAppStore.setState({ route: 'playground', routeHistory: [], backHandlers: [] });
  useAppStore.getState().resetPlaygroundState();
  while (dbs.length > 0) {
    const db = dbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('Fixed L4 universal Back / Close gesture across screens & modals', () => {
  it('closes SyncCubeModal, closes SolveAnalysisDrawer, and steps back to previous scramble on Playground (CW & CCW)', async () => {
    const db = freshDb('playground');
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    // 1. Closes SyncCubeModal on L'4 (CCW)
    useAppStore.getState().setSyncModalOpen(true);
    spinL4(mock, 1000, -1);
    expect(useAppStore.getState().syncModalOpen).toBe(false);

    // 2. Closes SolveAnalysisDrawer on L4
    useAppStore.setState({ selectedSolveId: 'solve-fake-1' });
    spinL4(mock, 3000, 1);
    expect(useAppStore.getState().selectedSolveId).toBeNull();

    // 3. Steps back to previous scramble on Playground
    useAppStore.getState().setScramble("R U R' U'");
    const firstScramble = useAppStore.getState().scramble;
    await useAppStore.getState().nextScramble();
    expect(useAppStore.getState().scramble).not.toBe(firstScramble);

    spinL4(mock, 5000, -1);
    expect(useAppStore.getState().scramble).toBe(firstScramble);
    expect(useAppStore.getState().scrambleTracker.recoveryMoves).toEqual([]);
  });

  it('exits Training active drill to DeckSelector, and returns straight to Playground when launched from Playground', async () => {
    const db = freshDb('training');
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    useAppStore.getState().setRoute('training');
    render(<TrainingPage />);
    await useTrainingStore.getState().hydrate();
    await useTrainingStore.getState().startSession({ source: 'subset', subsets: ['PLL'], limit: 1 }, 'learn');
    expect(useTrainingStore.getState().sessionActive).toBe(true);

    // 1. L4 inside normal Training session -> exits back to DeckSelector while staying on Training
    spinL4(mock, 1000, 1, true);
    expect(useTrainingStore.getState().sessionActive).toBe(false);
    expect(useAppStore.getState().route).toBe('training');

    // 2. L4 again on Training DeckSelector -> returns back to Playground!
    spinL4(mock, 3000, -1, true);
    expect(useAppStore.getState().route).toBe('playground');

    // 3. Direct drill launched from Playground (with returnRouteOnExit: 'playground') -> single L4 returns straight to Playground!
    const deck = useTrainingStore.getState().deck;
    useTrainingStore.getState().startDirectDeck(deck, 'learn', { returnRouteOnExit: 'playground' });
    useAppStore.getState().setRoute('training');
    expect(useTrainingStore.getState().sessionActive).toBe(true);
    expect(useAppStore.getState().route).toBe('training');

    spinL4(mock, 5000, 1, true);
    expect(useTrainingStore.getState().sessionActive).toBe(false);
    expect(useAppStore.getState().route).toBe('playground');
  });

  it('backs out of Settings subview to Settings Hub then back to Playground, and shows L4 locked in GestureRemapper', async () => {
    const db = freshDb('settings');
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    useAppStore.getState().setRoute('settings');
    render(<SettingsPage initialSection="gestures" />);

    // L4 is shown as locked (fixed) instead of an editable dropdown
    expect(screen.getByLabelText(/L4 cố định ở playground-idle/i)).toBeTruthy();

    // 1st L4: leaves Gestures subview -> returns to Settings Hub
    spinL4(mock, 1000, 1);
    expect(await screen.findByText(/Cấu hình cá nhân/i)).toBeTruthy();
    expect(useAppStore.getState().route).toBe('settings');

    // 2nd L4: leaves Settings Hub -> returns to Playground
    spinL4(mock, 3000, -1);
    expect(useAppStore.getState().route).toBe('playground');
  });
});
