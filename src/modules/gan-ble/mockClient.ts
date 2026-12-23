import {
  SOLVED_FACELETS,
  applyMove,
  parseAlg,
  type FaceChar,
  type Quaternion,
} from '../cube-engine';
import {
  SCREEN_Z2_QUAT,
  computeRelativeQuaternion,
  invertQuaternion,
  multiplyQuaternions,
  normalizeQuaternion,
  type ConnectionStatus,
  type QuarterDirection,
  type SmartCubeClient,
  type SmartCubeEvent,
  type SmartCubeListener,
} from './types';
import { cubeTelemetryRecorder } from './telemetryRecorder';

const OUTER_FACE_SET = new Set<string>(['U', 'R', 'F', 'D', 'L', 'B']);

export interface EmitAlgOptions {
  startTimestampMs?: number;
  stepMs?: number;
}

/**
 * Deterministic Mock GAN i4 Smart Cube Client for unit/integration tests and `?mockCube=1` dev preview.
 * Mirrors real GAN i4 behavior: all half-turns (e.g. R2) are emitted as two quarter-turns.
 */
export class MockGanCubeClient implements SmartCubeClient {
  private listeners = new Set<SmartCubeListener>();
  private status: ConnectionStatus = 'disconnected';
  private facelets: string = SOLVED_FACELETS;
  private serial = 0;
  private lastRawGyro: Quaternion | null = null;
  private zeroGyro: Quaternion | null = null;
  private deviceInfo = { name: 'GAN-i4-MOCK', macAddress: '00:11:22:33:44:55' };

  private emit(event: SmartCubeEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  async connect(): Promise<void> {
    this.status = 'connected';
    cubeTelemetryRecorder.resetSession({
      isMock: true,
      deviceName: this.deviceInfo.name,
      deviceMAC: this.deviceInfo.macAddress,
      protocolDriver: 'MockGanCubeClient',
    });
    this.emit({ type: 'STATUS', status: 'connected' });
    cubeTelemetryRecorder.recordHardware({
      hardwareName: this.deviceInfo.name,
      hardwareVersion: '4.0',
      softwareVersion: '4.0.0-mock',
      gyroSupported: true,
    });
    this.emit({
      type: 'HARDWARE',
      name: this.deviceInfo.name,
      macAddress: this.deviceInfo.macAddress,
      hardwareVersion: '4.0',
      softwareVersion: '4.0.0-mock',
      gyroSupported: true,
    });
    cubeTelemetryRecorder.recordBattery(92);
    this.emit({ type: 'BATTERY', level: 92 });
    cubeTelemetryRecorder.recordFacelets({ serial: this.serial, facelets: this.facelets });
    this.emit({ type: 'FACELETS', facelets: this.facelets, serial: this.serial });
  }

  async disconnect(): Promise<void> {
    this.status = 'disconnected';
    this.zeroGyro = null;
    this.lastRawGyro = null;
    this.emit({ type: 'STATUS', status: 'disconnected' });
  }

  /** Simulates a real GAN i4 auto-sleep or Bluetooth signal drop (unexpected disconnect). */
  simulateUnexpectedDisconnect(): void {
    this.status = 'disconnected';
    this.zeroGyro = null;
    this.lastRawGyro = null;
    this.emit({ type: 'STATUS', status: 'disconnected' });
  }

  async resetCube(): Promise<void> {
    this.facelets = SOLVED_FACELETS;
    this.serial = (this.serial + 1) & 0xff;
    this.emit({ type: 'FACELETS', facelets: this.facelets, serial: this.serial });
  }

  resetGyro(referenceTop: 'U' | 'D' = 'U'): void {
    const targetQuat: Quaternion = referenceTop === 'D' ? SCREEN_Z2_QUAT : [0, 0, 0, 1];
    if (this.lastRawGyro) {
      this.zeroGyro =
        referenceTop === 'D'
          ? multiplyQuaternions(this.lastRawGyro, invertQuaternion(SCREEN_Z2_QUAT))
          : this.lastRawGyro;
    } else {
      this.zeroGyro = referenceTop === 'D' ? invertQuaternion(SCREEN_Z2_QUAT) : null;
    }
    cubeTelemetryRecorder.recordMarker('RESET_GYRO', {
      referenceTop,
      zeroGyro: this.zeroGyro,
      lastRawGyro: this.lastRawGyro,
    });
    this.emit({
      type: 'GYRO',
      quaternion: targetQuat,
      rawQuaternion: this.lastRawGyro ?? [0, 0, 0, 1],
    });
  }

  async requestBattery(): Promise<void> {
    this.emit({ type: 'BATTERY', level: 92 });
  }

  async requestFacelets(): Promise<void> {
    this.emit({ type: 'FACELETS', facelets: this.facelets, serial: this.serial });
  }

  setFacelets(facelets: string): void {
    this.facelets = facelets;
    this.serial = (this.serial + 1) & 0xff;
    this.emit({ type: 'FACELETS', facelets: this.facelets, serial: this.serial });
  }

  emitQuarterMove(face: FaceChar, direction: QuarterDirection, timestampMs = Date.now()): void {
    const move = direction === 1 ? face : `${face}'`;
    this.facelets = applyMove(this.facelets, move);
    this.serial = (this.serial + 1) & 0xff;
    cubeTelemetryRecorder.recordMove({
      faceIndex: ['U', 'R', 'F', 'D', 'L', 'B'].indexOf(face),
      face,
      directionRaw: direction === 1 ? 0 : 1,
      move,
      serial: this.serial,
      cubeTimestampMs: timestampMs,
      localTimestampMs: timestampMs,
      nextFacelets: this.facelets,
    });
    this.emit({
      type: 'MOVE',
      face,
      direction,
      move,
      cubeTimestampMs: timestampMs,
      hostTimestampMs: timestampMs,
      serial: this.serial,
    });
  }

  emitAlg(alg: string, options: EmitAlgOptions = {}): void {
    const { startTimestampMs = Date.now(), stepMs = 80 } = options;
    const tokens = parseAlg(alg);
    let ts = startTimestampMs;
    for (const token of tokens) {
      if (!OUTER_FACE_SET.has(token.base)) continue;
      const face = token.base as FaceChar;
      if (token.amount === 2) {
        this.emitQuarterMove(face, 1, ts);
        ts += stepMs;
        this.emitQuarterMove(face, 1, ts);
        ts += stepMs;
      } else {
        this.emitQuarterMove(face, token.amount === 1 ? 1 : -1, ts);
        ts += stepMs;
      }
    }
  }

  emitRawGyro(raw: Quaternion, solveOffsetMs?: number): void {
    const normalized = normalizeQuaternion(raw);
    this.lastRawGyro = normalized;
    const rel = computeRelativeQuaternion(normalized, this.zeroGyro);
    cubeTelemetryRecorder.recordGyro({
      raw: normalized,
      velocity: null,
      zeroGyro: this.zeroGyro,
      relGan: rel,
      relScreen: rel,
    });
    this.emit({
      type: 'GYRO',
      quaternion: rel,
      rawQuaternion: normalized,
      ...(solveOffsetMs !== undefined ? { solveOffsetMs } : {}),
    });
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  getFacelets(): string {
    return this.facelets;
  }

  getDeviceInfo(): { name: string; macAddress: string } | null {
    return this.status === 'connected' ? this.deviceInfo : null;
  }

  subscribe(listener: SmartCubeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
