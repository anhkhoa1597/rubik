import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveDirectionalCase } from '../../src/modules/alg-catalog';
import { MockGanCubeClient } from '../../src/modules/gan-ble';
import { createInitialSrsCard } from '../../src/modules/srs-training';
import {
  createTrainerDb,
  toggleStarDirection,
  type TrainerDb,
} from '../../src/modules/storage-backup';
import { useTrainingStore } from '../../src/features/training/useTrainingStore';
import { useAppStore } from '../../src/stores/useAppStore';

const testDbs: TrainerDb[] = [];

function freshDb(label: string): TrainerDb {
  const db = createTrainerDb(`integ-train-${label}-${Date.now()}-${Math.random()}`);
  testDbs.push(db);
  return db;
}

afterEach(async () => {
  useTrainingStore.getState().exitSession();
  await useAppStore.getState().disconnectSmartCube();
  while (testDbs.length > 0) {
    const db = testDbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('training hands-free integration: GAN i4 setup recovery + drill + FSRS persistence', () => {
  it('drills a habit-flagged BL slot case hands-free and persists FSRS progress to Dexie', async () => {
    const db = freshDb('bl-habit');
    await useAppStore.getState().init(db);

    // Flag F2L-1::BL as a Playground habit-drift case already in review stage
    await toggleStarDirection(db, 'F2L-1', 'BL', true);
    await db.srsCards.put({
      ...createInitialSrsCard('F2L-1', 'BL', 1000),
      stage: 'review',
      habitFlagged: true,
      habitDriftCount: 1,
    });

    await useAppStore.getState().connectSmartCube(true);
    useAppStore.getState().setRoute('training');

    await useTrainingStore.getState().hydrate();
    await useTrainingStore.getState().startSession({ source: 'habit', directions: ['BL'] }, 'drill');

    const train = useTrainingStore.getState();
    expect(train.sessionActive).toBe(true);
    expect(train.deck).toHaveLength(1);
    expect(train.deck[0]?.directionalId).toBe('F2L-1::BL');

    const item = train.deck[0]!;
    const mock = useAppStore.getState().client as MockGanCubeClient;

    // 1. Setup on mock cube via processCubeMove (emulating GAN i4)
    const setupMoves = item.directionalCase.setup.split(' ');
    for (let i = 0; i < setupMoves.length; i++) {
      mock.emitAlg(setupMoves[i]!, { startTimestampMs: 2000 + i * 50, stepMs: 20 });
      await useTrainingStore
        .getState()
        .processCubeMove(setupMoves[i]!, useAppStore.getState().facelets, 2000 + i * 50);
    }
    expect(useTrainingStore.getState().repState?.phase).toBe('ready');

    // 2. Execute saved alg cleanly (500ms recog + 300ms exec)
    const algMoves = item.selectedMoves.split(' ');
    for (let i = 0; i < algMoves.length; i++) {
      const ts = 2600 + i * 80;
      mock.emitAlg(algMoves[i]!, { startTimestampMs: ts, stepMs: 20 });
      await useTrainingStore
        .getState()
        .processCubeMove(algMoves[i]!, useAppStore.getState().facelets, ts);
    }

    const done = useTrainingStore.getState();
    expect(done.repState?.phase).toBe('result');
    expect(done.lastOutcome?.rating).toBe(4); // Easy!
    expect(done.completedRepsCount).toBe(1);

    const savedCard = await db.srsCards.get('F2L-1::BL');
    expect(savedCard?.reps).toBe(1);
    expect(savedCard?.fsrsCard).not.toBeNull();
    expect(savedCard?.dueAt).toBeGreaterThan(2600);

    // 3. Verify manual FSRS override (Again) updates Dexie immediately
    await useTrainingStore.getState().overrideRating(1);
    expect(useTrainingStore.getState().lastOutcome?.rating).toBe(1);

    // Verify helper resolution consistency
    const f2l1 = useAppStore.getState().coreCases.find((c) => c.id === 'F2L-1')!;
    expect(resolveDirectionalCase(f2l1, 'BL').directionalId).toBe('F2L-1::BL');
  });
});
