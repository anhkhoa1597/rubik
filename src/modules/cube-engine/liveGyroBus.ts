import type { Quaternion } from './Cube3D';

type LiveGyroListener = (quaternion: Quaternion | null) => void;

let currentLiveGyro: Quaternion | null = null;
const listeners = new Set<LiveGyroListener>();

/**
 * High-frequency, zero-React-rerender pub/sub bus for GAN i4 gyro packets.
 * Canvas 3D renderers subscribe directly so 30-120Hz IMU telemetry never
 * triggers React reconciliation across PlaygroundPage / Training views.
 */
export function publishLiveGyro(quaternion: Quaternion | null): void {
  currentLiveGyro = quaternion;
  for (const listener of listeners) {
    listener(quaternion);
  }
}

export function getLiveGyro(): Quaternion | null {
  return currentLiveGyro;
}

export function subscribeLiveGyro(listener: LiveGyroListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface LiveMoveTransition {
  prevFacelets: string;
  move: string;
  postFacelets: string;
}

const MAX_RECENT_LIVE_MOVES = 16;
const recentLiveMoves: LiveMoveTransition[] = [];

/**
 * Records every live smart-cube move transition into a tiny ring buffer so Cube3D
 * can still animate every intermediate turn cleanly even when React batches 2+ BLE
 * moves (fast fingertricks, double-flicks, or 0xD1 recovery bursts) into one render.
 */
export function recordLiveMove(prevFacelets: string, move: string, postFacelets: string): void {
  if (!move || prevFacelets === postFacelets) return;
  recentLiveMoves.push({ prevFacelets, move, postFacelets });
  if (recentLiveMoves.length > MAX_RECENT_LIVE_MOVES) {
    recentLiveMoves.splice(0, recentLiveMoves.length - MAX_RECENT_LIVE_MOVES);
  }
}

/**
 * Walks backward through the recent live move buffer to recover the exact ordered
 * sequence of transitions from `fromFacelets` -> `toFacelets` (up to `maxSteps`).
 */
export function findLiveMovePath(
  fromFacelets: string,
  toFacelets: string,
  maxSteps = 6,
): LiveMoveTransition[] | null {
  if (fromFacelets === toFacelets || recentLiveMoves.length === 0) return null;

  let target = toFacelets;
  const reversed: LiveMoveTransition[] = [];

  for (let i = recentLiveMoves.length - 1; i >= 0 && reversed.length < maxSteps; i--) {
    const entry = recentLiveMoves[i]!;
    if (entry.postFacelets === target) {
      reversed.push(entry);
      if (entry.prevFacelets === fromFacelets) {
        return reversed.reverse();
      }
      target = entry.prevFacelets;
    }
  }

  return null;
}
