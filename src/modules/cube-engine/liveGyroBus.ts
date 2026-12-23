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
