import { describe, expect, it } from 'vitest';
import { type FaceChar } from '../../src/modules/cube-engine';
import {
  ALL_6_GESTURES,
  DEFAULT_GESTURE_CONFIG,
  GestureDetector,
  mergeGestureConfig,
  type GestureId8,
} from '../../src/modules/gesture-engine';

function feedMoves(
  detector: GestureDetector,
  moves: readonly { face: FaceChar; direction: 1 | -1; ts: number }[],
  context: 'playground-idle' | 'playground-solving' | 'training-learn' | 'training-drill' | 'algorithms',
) {
  const fired = [];
  for (const m of moves) {
    const res = detector.pushMove({ face: m.face, direction: m.direction, timestampMs: m.ts }, context);
    if (res) fired.push(res);
  }
  return fired;
}

describe('gesture-engine: 8x gestures (R8/L8/F8/B8/U8/D8) & SyncCubeModal 4x exception', () => {
  it('recognizes all 6 gestures on 8 turns (CW & CCW) and ignores 4 turns unless forceEmit4x is passed', () => {
    expect(ALL_6_GESTURES).toHaveLength(6);

    const detector = new GestureDetector();
    const mappedSideFaces: readonly FaceChar[] = ['R', 'L', 'F', 'B'];
    let t = 1000;

    for (const face of mappedSideFaces) {
      const expectedGesture: GestureId8 = `${face}8`;

      // 4 turns must NOT fire outside SyncCubeModal
      const fourTurns = feedMoves(
        detector,
        [0, 1, 2, 3].map((k) => ({ face, direction: 1 as const, ts: t + k * 120 })),
        'training-drill',
      );
      expect(fourTurns).toHaveLength(0);
      t += 4000;

      // 8 CW turns trigger the mapped 8x gesture
      const firedCw = feedMoves(
        detector,
        Array.from({ length: 8 }, (_, k) => ({ face, direction: 1 as const, ts: t + k * 120 })),
        'training-drill',
      );
      expect(firedCw).toHaveLength(1);
      expect(firedCw[0]?.gesture).toBe(expectedGesture);
      expect(firedCw[0]?.action).toBe(DEFAULT_GESTURE_CONFIG.maps['training-drill'][expectedGesture]);
      t += 4000;

      // Counter-clockwise 8x turns trigger the EXACT same face gesture
      const firedCcw = feedMoves(
        detector,
        Array.from({ length: 8 }, (_, k) => ({ face, direction: -1 as const, ts: t + k * 120 })),
        'training-drill',
      );
      expect(firedCcw).toHaveLength(1);
      expect(firedCcw[0]?.gesture).toBe(expectedGesture);
      expect(firedCcw[0]?.action).toBe(DEFAULT_GESTURE_CONFIG.maps['training-drill'][expectedGesture]);
      t += 4000;
    }

    // U4 / D4 (4 turns) do NOT fire Reset Gyro / Reset Cube
    const fourU = feedMoves(
      detector,
      [0, 1, 2, 3].map((k) => ({ face: 'U' as const, direction: 1 as const, ts: t + k * 120 })),
      'playground-idle',
    );
    expect(fourU).toHaveLength(0);
    t += 4000;

    // SyncCubeModal exception: forceEmit4x allows U4 / D4 / L4 on 4 turns
    let syncRes = null;
    for (let k = 0; k < 4; k++) {
      syncRes = detector.pushMove(
        { face: 'U', direction: 1, timestampMs: t + k * 120 },
        'playground-idle',
        { forceEmit4x: ['U4', 'D4', 'L4'] },
      );
    }
    expect(syncRes?.gesture).toBe('U4');
    t += 4000;

    // U8 (8× U CW and 8× U' CCW) triggers RESET_GYRO outside solving
    const eightU = feedMoves(
      detector,
      Array.from({ length: 8 }, (_, k) => ({ face: 'U' as const, direction: 1 as const, ts: t + k * 120 })),
      'playground-idle',
    );
    expect(eightU).toHaveLength(1);
    expect(eightU[0]?.gesture).toBe('U8');
    expect(eightU[0]?.action).toBe('RESET_GYRO');
    t += 4000;

    const eightUPrime = feedMoves(
      detector,
      Array.from({ length: 8 }, (_, k) => ({ face: 'U' as const, direction: -1 as const, ts: t + k * 120 })),
      'training-drill',
    );
    expect(eightUPrime).toHaveLength(1);
    expect(eightUPrime[0]?.gesture).toBe('U8');
    expect(eightUPrime[0]?.action).toBe('RESET_GYRO');
    t += 4000;

    // D8 (8× D CW and 8× D' CCW) triggers RESET_CUBE outside solving
    const eightD = feedMoves(
      detector,
      Array.from({ length: 8 }, (_, k) => ({ face: 'D' as const, direction: 1 as const, ts: t + k * 120 })),
      'playground-idle',
    );
    expect(eightD).toHaveLength(1);
    expect(eightD[0]?.gesture).toBe('D8');
    expect(eightD[0]?.action).toBe('RESET_CUBE');
    t += 4000;

    const eightDPrime = feedMoves(
      detector,
      Array.from({ length: 8 }, (_, k) => ({ face: 'D' as const, direction: -1 as const, ts: t + k * 120 })),
      'playground-idle',
    );
    expect(eightDPrime).toHaveLength(1);
    expect(eightDPrime[0]?.gesture).toBe('D8');
    expect(eightDPrime[0]?.action).toBe('RESET_CUBE');
  });

  it('migrates legacy 12-gesture configs safely by stripping CCW keys while preserving custom CW remaps', () => {
    const legacyRaw = {
      maps: {
        'playground-idle': {
          U4: 'RESET_GYRO',
          "U'4": 'PLAYGROUND_NEXT_SCRAMBLE',
          R4: 'PLAYGROUND_TOGGLE_PLUS2', // untouched old default -> upgrades to PLAYGROUND_NEXT_SCRAMBLE
          F4: 'NAV_ALGORITHMS', // custom remap -> preserved!
        },
        'training-drill': {
          "R'4": 'TRAINING_REPEAT_CASE',
          L4: 'TRAINING_SWITCH_MODE', // untouched old default -> upgrades to TRAINING_REPEAT_CASE
          B4: 'TRAINING_SRS_AGAIN', // custom remap -> preserved!
        },
      },
    } as unknown as Parameters<typeof mergeGestureConfig>[0];

    const merged = mergeGestureConfig(legacyRaw);
    expect(Object.keys(merged.maps['playground-idle']).sort()).toEqual([...ALL_6_GESTURES].sort());
    expect(merged.maps['playground-idle'].R8).toBe('PLAYGROUND_NEXT_SCRAMBLE');
    expect(merged.maps['playground-idle'].F8).toBe('NAV_ALGORITHMS');
    // L8 is permanently fixed as NAV_BACK across all contexts; legacy U4 RESET_GYRO is cleared to NONE
    expect(merged.maps['playground-idle'].U8).toBe('NONE');
    expect(merged.maps['playground-idle'].D8).toBe('NONE');
    expect(merged.maps['playground-idle'].L8).toBe('NAV_BACK');
    expect(merged.maps['training-drill'].L8).toBe('NAV_BACK');
    expect(merged.maps['training-drill'].B8).toBe('TRAINING_SRS_AGAIN');
  });

  it('rejects interleaved moves, opposite-direction mixes, and expired time windows', () => {
    const detector = new GestureDetector({ windowMs: 1000 });

    // Interleaved R between U turns resets the run
    const interleaved = feedMoves(
      detector,
      [
        { face: 'U', direction: 1, ts: 100 },
        { face: 'U', direction: 1, ts: 200 },
        { face: 'R', direction: 1, ts: 300 },
        { face: 'U', direction: 1, ts: 400 },
        { face: 'U', direction: 1, ts: 500 },
      ],
      'playground-idle',
    );
    expect(interleaved).toHaveLength(0);

    // Mixing CW and CCW on same face does not fire
    const mixedDir = feedMoves(
      detector,
      [
        { face: 'F', direction: 1, ts: 2000 },
        { face: 'F', direction: 1, ts: 2100 },
        { face: 'F', direction: -1, ts: 2200 },
        { face: 'F', direction: 1, ts: 2300 },
      ],
      'training-drill',
    );
    expect(mixedDir).toHaveLength(0);

    // 8 turns spread over > windowMs (1000ms) does not fire
    const slow = feedMoves(
      detector,
      Array.from({ length: 8 }, (_, k) => ({ face: 'R' as const, direction: 1 as const, ts: 5000 + k * 200 })),
      'playground-idle',
    );
    expect(slow).toHaveLength(0);
  });

  it('enforces post-trigger cooldown and supports custom action remapping', () => {
    const config = mergeGestureConfig({
      cooldownMs: 500,
      maps: {
        'training-drill': {
          R8: 'TRAINING_TOGGLE_STAR',
        },
      },
    });
    const detector = new GestureDetector(config);

    // 9 rapid R turns within cooldown fire only once and map to remapped action
    const fired = feedMoves(
      detector,
      Array.from({ length: 9 }, (_, k) => ({ face: 'R' as const, direction: 1 as const, ts: 1000 + k * 100 })),
      'training-drill',
    );
    expect(fired).toHaveLength(1);
    expect(fired[0]?.action).toBe('TRAINING_TOGGLE_STAR');
  });
});

describe('gesture-engine: active-timer lock and U8 emergency abort', () => {
  it('locks all 6 standard 4x gestures during playground-solving, including U4 and U7', () => {
    const detector = new GestureDetector();

    // R4, R'4, and mixed-direction U turns during solving must NOT fire
    const nonU = feedMoves(
      detector,
      [
        { face: 'R', direction: 1, ts: 100 },
        { face: 'R', direction: 1, ts: 180 },
        { face: 'R', direction: 1, ts: 260 },
        { face: 'R', direction: 1, ts: 340 },
        { face: 'R', direction: -1, ts: 420 },
        { face: 'R', direction: -1, ts: 500 },
        { face: 'R', direction: -1, ts: 580 },
        { face: 'R', direction: -1, ts: 660 },
        { face: 'U', direction: 1, ts: 800 },
        { face: 'U', direction: 1, ts: 880 },
        { face: 'U', direction: 1, ts: 960 },
        { face: 'U', direction: 1, ts: 1040 },
        { face: 'U', direction: -1, ts: 1120 },
        { face: 'U', direction: -1, ts: 1200 },
        { face: 'U', direction: -1, ts: 1280 },
        { face: 'U', direction: -1, ts: 1360 },
      ],
      'playground-solving',
    );
    expect(nonU).toHaveLength(0);

    // 7 clockwise U turns, 7 CCW U' turns, or 8 D turns (D8) during solving must NOT fire
    const sevenU = feedMoves(
      detector,
      Array.from({ length: 7 }, (_, i) => ({ face: 'U' as const, direction: 1 as const, ts: 2000 + i * 150 })),
      'playground-solving',
    );
    expect(sevenU).toHaveLength(0);

    const sevenUPrime = feedMoves(
      detector,
      Array.from({ length: 7 }, (_, i) => ({ face: 'U' as const, direction: -1 as const, ts: 4000 + i * 150 })),
      'playground-solving',
    );
    expect(sevenUPrime).toHaveLength(0);

    const eightD = feedMoves(
      detector,
      Array.from({ length: 8 }, (_, i) => ({ face: 'D' as const, direction: 1 as const, ts: 7000 + i * 150 })),
      'playground-solving',
    );
    expect(eightD).toHaveLength(0);
  });

  it('triggers PLAYGROUND_ABORT_SOLVE immediately on 8 consecutive U or U-prime turns (U8)', () => {
    const detector = new GestureDetector();

    const eightU = feedMoves(
      detector,
      Array.from({ length: 8 }, (_, i) => ({ face: 'U' as const, direction: 1 as const, ts: 3000 + i * 180 })),
      'playground-solving',
    );

    expect(eightU).toHaveLength(1);
    expect(eightU[0]?.gesture).toBe('U8');
    expect(eightU[0]?.action).toBe('PLAYGROUND_ABORT_SOLVE');

    const eightUPrime = feedMoves(
      detector,
      Array.from({ length: 8 }, (_, i) => ({ face: 'U' as const, direction: -1 as const, ts: 6000 + i * 180 })),
      'playground-solving',
    );

    expect(eightUPrime).toHaveLength(1);
    expect(eightUPrime[0]?.gesture).toBe('U8');
    expect(eightUPrime[0]?.action).toBe('PLAYGROUND_ABORT_SOLVE');
  });

  it('clears buffer on reset() so pre-solve U turns cannot leak into U8 after timer starts', () => {
    const detector = new GestureDetector();

    // 3 U turns while idle
    feedMoves(
      detector,
      [0, 1, 2].map((i) => ({ face: 'U' as const, direction: 1 as const, ts: 1000 + i * 100 })),
      'playground-idle',
    );

    // Timer starts -> reset buffer
    detector.reset();

    // Only 5 U turns during solving must NOT abort (3 + 5 = 8 should not bridge across reset)
    const fiveU = feedMoves(
      detector,
      [0, 1, 2, 3, 4].map((i) => ({ face: 'U' as const, direction: 1 as const, ts: 1400 + i * 100 })),
      'playground-solving',
    );
    expect(fiveU).toHaveLength(0);
  });
});
