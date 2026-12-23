import { type FaceChar, type Quaternion } from '../cube-engine';

export type QuarterDirection = 1 | -1;

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface CubeMoveEvent {
  type: 'MOVE';
  face: FaceChar;
  direction: QuarterDirection;
  move: string; // e.g. "R" or "R'"
  cubeTimestampMs: number | null;
  hostTimestampMs: number;
  serial: number;
}

export interface CubeFaceletsEvent {
  type: 'FACELETS';
  facelets: string;
  serial: number;
}

export interface CubeGyroEvent {
  type: 'GYRO';
  quaternion: Quaternion;
  rawQuaternion: Quaternion;
  /** Optional solve-relative timestamp override (ms) used by deterministic mock solves/tests. */
  solveOffsetMs?: number;
}

export interface CubeBatteryEvent {
  type: 'BATTERY';
  level: number;
}

export interface CubeHardwareEvent {
  type: 'HARDWARE';
  name: string;
  macAddress: string;
  hardwareVersion?: string;
  softwareVersion?: string;
  gyroSupported?: boolean;
}

export interface CubeStatusEvent {
  type: 'STATUS';
  status: ConnectionStatus;
  error?: string;
}

export type SmartCubeEvent =
  | CubeMoveEvent
  | CubeFaceletsEvent
  | CubeGyroEvent
  | CubeBatteryEvent
  | CubeHardwareEvent
  | CubeStatusEvent;

export type SmartCubeListener = (event: SmartCubeEvent) => void;

export interface SmartCubeClient {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  resetCube(): Promise<void>;
  /**
   * Sets the current physical cube hold as the reference zero pose.
   * - `'U'` (default, Playground): current hold is White on top · Green in front (`[0, 0, 0, 1]`).
   * - `'D'` (Training CFOP): current hold is Yellow on top · Green in front (`[0, 0, 1, 0]`, `z2`).
   */
  resetGyro(referenceTop?: 'U' | 'D'): void;
  requestBattery(): Promise<void>;
  requestFacelets(): Promise<void>;
  getStatus(): ConnectionStatus;
  getFacelets(): string;
  getDeviceInfo(): { name: string; macAddress: string } | null;
  subscribe(listener: SmartCubeListener): () => void;
}

export interface MacProviderDeps {
  lookupMac: (deviceName: string, deviceId?: string) => Promise<string | null>;
  requestManualMac: (deviceName: string) => Promise<string | null>;
  saveMac: (deviceName: string, macAddress: string, deviceId?: string) => Promise<void>;
}

export function normalizeMacAddress(raw: string): string | null {
  const hex = raw.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (hex.length !== 12) return null;
  return hex.match(/.{2}/g)?.join(':') ?? null;
}

export function normalizeQuaternion(q: Quaternion): Quaternion {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-8) return [0, 0, 0, 1];
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

export function invertQuaternion(q: Quaternion): Quaternion {
  const [x, y, z, w] = normalizeQuaternion(q);
  return [-x, -y, -z, w];
}

export function multiplyQuaternions(a: Quaternion, b: Quaternion): Quaternion {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return normalizeQuaternion([
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]);
}

/**
 * Computes orientation relative to a saved zero reference quaternion:
 * q_rel = inverse(q_zero) * q_raw
 */
export function computeRelativeQuaternion(raw: Quaternion, zero: Quaternion | null): Quaternion {
  const normRaw = normalizeQuaternion(raw);
  if (!zero) return normRaw;
  return multiplyQuaternions(invertQuaternion(zero), normRaw);
}

/**
 * 180° rotation around GAN +Y (Blue/Green front-back axis): maps White-top -> Yellow-top
 * while keeping Green in front. Under `ganToScreenQuaternion`, this maps to `SCREEN_Z2_QUAT`.
 */
export const GAN_Z2_QUAT: Quaternion = [0, 1, 0, 0];

/** 180° rotation around screen +Z (front-back axis): Yellow on top · White on bottom · Green in front. */
export const SCREEN_Z2_QUAT: Quaternion = [0, 0, 1, 0];

/**
 * Remaps a relative quaternion from the GAN i4 hardware IMU frame
 * (Right-Handed: +X = Red/Right, +Y = Blue/Back, +Z = White/Up)
 * into our WCA / Screen 3D frame (+X = Right/x, +Y = Down/-y, +Z = Front/z):
 *   x_screen = -x_gan  (WCA x = Front Green -> Up White)
 *   y_screen = +z_gan  (WCA y = Front Green -> Left Orange => y_screen = -sin(theta/2))
 *   z_screen = +y_gan  (WCA z = Up White -> Right Red)
 * Determinant = +1 (proper SO(3) change of basis preserving quaternion composition!).
 */
export function ganToScreenQuaternion(qGan: Quaternion): Quaternion {
  const [xg, yg, zg, w] = normalizeQuaternion(qGan);
  return [-xg, zg, yg, w];
}
