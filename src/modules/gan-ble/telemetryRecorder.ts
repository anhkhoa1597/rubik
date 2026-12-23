import type { GanCubeEvent } from 'gan-web-bluetooth';
import { quaternionToEulerDeg, type EulerAnglesDeg, type Quaternion } from '../cube-engine';
import type { ConnectionStatus } from './types';

export interface AngularVelocity {
  x: number;
  y: number;
  z: number;
}

export interface TelemetryConnectionInfo {
  isMock: boolean;
  status: ConnectionStatus;
  deviceName: string | null;
  macPrefix: string | null;
  hasMac: boolean;
  protocolDriver: string | null;
  commandCharUuid: string | null;
  stateCharUuid: string | null;
  connectedAtIso: string | null;
  connectedAtMs: number | null;
}

export interface TelemetryHardwareInfo {
  hardwareName?: string;
  hardwareVersion?: string;
  softwareVersion?: string;
  productDate?: string;
  gyroSupported?: boolean;
  receivedAtMs: number;
}

export interface TelemetryFaceletsSnapshot {
  serial: number;
  facelets: string;
  state?: {
    CP: number[];
    CO: number[];
    EP: number[];
    EO: number[];
  };
  receivedAtMs: number;
}

export type TelemetryTimelineEvent =
  | {
      seq: number;
      hostMs: number;
      relMs: number;
      type: 'STATUS';
      status: ConnectionStatus;
      error?: string;
    }
  | {
      seq: number;
      hostMs: number;
      relMs: number;
      type: 'HARDWARE';
      hardwareName?: string;
      hardwareVersion?: string;
      softwareVersion?: string;
      productDate?: string;
      gyroSupported?: boolean;
      ganTimestamp?: number;
    }
  | {
      seq: number;
      hostMs: number;
      relMs: number;
      type: 'BATTERY';
      level: number;
      ganTimestamp?: number;
    }
  | {
      seq: number;
      hostMs: number;
      relMs: number;
      type: 'FACELETS';
      serial: number;
      facelets: string;
      state?: {
        CP: number[];
        CO: number[];
        EP: number[];
        EO: number[];
      };
      ganTimestamp?: number;
    }
  | {
      seq: number;
      hostMs: number;
      relMs: number;
      type: 'MOVE';
      faceIndex: number;
      face: string;
      directionRaw: number;
      move: string;
      serial: number;
      cubeTimestampMs: number | null;
      localTimestampMs: number | null;
      ganTimestamp?: number;
      deltaFromPrevMoveMs: number | null;
      deltaCubeTimestampMs: number | null;
      gyroAtMove: {
        raw: Quaternion;
        velocity: AngularVelocity | null;
        relGan: Quaternion;
        relScreen: Quaternion;
        eulerDeg: EulerAnglesDeg;
      } | null;
    }
  | {
      seq: number;
      hostMs: number;
      relMs: number;
      type: 'GYRO';
      raw: Quaternion;
      velocity: AngularVelocity | null;
      relGan: Quaternion;
      relScreen: Quaternion;
      eulerDeg: EulerAnglesDeg;
      ganTimestamp?: number;
    }
  | {
      seq: number;
      hostMs: number;
      relMs: number;
      type: 'MARKER';
      label: string;
      detail?: Record<string, unknown>;
    };

export interface CubeTelemetrySnapshot {
  schemaVersion: 1;
  exportedAtIso: string;
  environment: {
    userAgent: string;
    platform: string;
    viewport: { width: number; height: number; dpr: number } | null;
    webBluetoothAvailable: boolean;
  };
  appContext: Record<string, unknown>;
  connection: TelemetryConnectionInfo & { connectedDurationMs: number | null };
  hardware: TelemetryHardwareInfo | null;
  battery: {
    latestLevel: number | null;
    history: { hostMs: number; level: number }[];
  };
  currentState: {
    facelets: string;
    lastFaceletsPacket: TelemetryFaceletsSnapshot | null;
    zeroGyro: Quaternion | null;
    lastRawGyro: Quaternion | null;
    lastVelocity: AngularVelocity | null;
    lastRelGan: Quaternion | null;
    lastRelScreen: Quaternion | null;
    lastEulerDeg: EulerAnglesDeg | null;
  };
  stats: {
    eventCounts: Record<string, number>;
    gyroRawPackets: number;
    gyroRecordedPackets: number;
    gyroDroppedIdlePackets: number;
    gyroSampleRateHz: number | null;
    gyroIntervalMs: { min: number; median: number; max: number } | null;
    timelineLength: number;
  };
  timeline: TelemetryTimelineEvent[];
}

const MAX_TIMELINE_EVENTS = 3000;
const IDLE_GYRO_MIN_INTERVAL_MS = 250;
const IDLE_GYRO_QUAT_DELTA = 0.0015;
const ACTIVE_WINDOW_AFTER_MOVE_MS = 500;

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function roundQuat(q: Quaternion): Quaternion {
  return [round4(q[0]), round4(q[1]), round4(q[2]), round4(q[3])];
}

function maskMacPrefix(mac: string | null | undefined): string | null {
  if (!mac) return null;
  const trimmed = mac.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(':');
  if (parts.length === 6) {
    return `${parts[0]}:${parts[1]}:${parts[2]}:XX:XX:XX`;
  }
  return trimmed.slice(0, 8);
}

function quatMaxDelta(a: Quaternion, b: Quaternion): number {
  return Math.max(
    Math.abs(a[0] - b[0]),
    Math.abs(a[1] - b[1]),
    Math.abs(a[2] - b[2]),
    Math.abs(a[3] - b[3]),
  );
}

export class CubeTelemetryRecorder {
  private seq = 0;
  private connection: TelemetryConnectionInfo = {
    isMock: false,
    status: 'disconnected',
    deviceName: null,
    macPrefix: null,
    hasMac: false,
    protocolDriver: null,
    commandCharUuid: null,
    stateCharUuid: null,
    connectedAtIso: null,
    connectedAtMs: null,
  };
  private hardware: TelemetryHardwareInfo | null = null;
  private batteryLevel: number | null = null;
  private batteryHistory: { hostMs: number; level: number }[] = [];
  private facelets = '';
  private lastFaceletsPacket: TelemetryFaceletsSnapshot | null = null;
  private zeroGyro: Quaternion | null = null;
  private lastRawGyro: Quaternion | null = null;
  private lastVelocity: AngularVelocity | null = null;
  private lastRelGan: Quaternion | null = null;
  private lastRelScreen: Quaternion | null = null;
  private lastEulerDeg: EulerAnglesDeg | null = null;

  private eventCounts: Record<string, number> = {};
  private gyroRawPackets = 0;
  private gyroRecordedPackets = 0;
  private gyroDroppedIdlePackets = 0;
  private lastGyroRawHostMs: number | null = null;
  private lastRecordedGyroHostMs: number | null = null;
  private lastRecordedGyroRaw: Quaternion | null = null;
  private gyroIntervalsMs: number[] = [];

  private lastMoveHostMs: number | null = null;
  private lastMoveCubeTs: number | null = null;
  private lastActionHostMs = 0;

  private timeline: TelemetryTimelineEvent[] = [];

  resetSession(info: {
    isMock: boolean;
    deviceName: string | null;
    deviceMAC?: string | null;
    protocolDriver?: string | null;
    commandCharUuid?: string | null;
    stateCharUuid?: string | null;
  }): void {
    const now = Date.now();
    this.seq = 0;
    this.connection = {
      isMock: info.isMock,
      status: 'connected',
      deviceName: info.deviceName,
      macPrefix: maskMacPrefix(info.deviceMAC),
      hasMac: Boolean(info.deviceMAC && info.deviceMAC.trim().length > 0),
      protocolDriver: info.protocolDriver ?? null,
      commandCharUuid: info.commandCharUuid ?? null,
      stateCharUuid: info.stateCharUuid ?? null,
      connectedAtIso: new Date(now).toISOString(),
      connectedAtMs: now,
    };
    this.hardware = null;
    this.batteryLevel = null;
    this.batteryHistory = [];
    this.facelets = '';
    this.lastFaceletsPacket = null;
    this.zeroGyro = null;
    this.lastRawGyro = null;
    this.lastVelocity = null;
    this.lastRelGan = null;
    this.lastRelScreen = null;
    this.lastEulerDeg = null;
    this.eventCounts = {};
    this.gyroRawPackets = 0;
    this.gyroRecordedPackets = 0;
    this.gyroDroppedIdlePackets = 0;
    this.lastGyroRawHostMs = null;
    this.lastRecordedGyroHostMs = null;
    this.lastRecordedGyroRaw = null;
    this.gyroIntervalsMs = [];
    this.lastMoveHostMs = null;
    this.lastMoveCubeTs = null;
    this.lastActionHostMs = now;
    this.timeline = [];
    this.pushEvent({
      type: 'STATUS',
      status: 'connected',
    });
  }

  recordStatus(status: ConnectionStatus, error?: string): void {
    this.connection.status = status;
    this.bumpCount('STATUS');
    this.pushEvent({ type: 'STATUS', status, error });
  }

  recordMarker(label: string, detail?: Record<string, unknown>): void {
    this.lastActionHostMs = Date.now();
    if (
      label === 'RESET_GYRO' &&
      detail &&
      Array.isArray(detail.zeroGyro) &&
      detail.zeroGyro.length === 4
    ) {
      const z = detail.zeroGyro as [number, number, number, number];
      this.zeroGyro = roundQuat(z);
    }
    this.bumpCount('MARKER');
    this.pushEvent({ type: 'MARKER', label, detail });
  }

  recordHardware(info: {
    hardwareName?: string;
    hardwareVersion?: string;
    softwareVersion?: string;
    productDate?: string;
    gyroSupported?: boolean;
    ganTimestamp?: number;
  }): void {
    const now = Date.now();
    this.hardware = {
      hardwareName: info.hardwareName,
      hardwareVersion: info.hardwareVersion,
      softwareVersion: info.softwareVersion,
      productDate: info.productDate,
      gyroSupported: info.gyroSupported,
      receivedAtMs: now,
    };
    this.bumpCount('HARDWARE');
    this.pushEvent({
      type: 'HARDWARE',
      hardwareName: info.hardwareName,
      hardwareVersion: info.hardwareVersion,
      softwareVersion: info.softwareVersion,
      productDate: info.productDate,
      gyroSupported: info.gyroSupported,
      ganTimestamp: info.ganTimestamp,
    });
  }

  recordBattery(level: number, ganTimestamp?: number): void {
    const now = Date.now();
    this.batteryLevel = level;
    this.batteryHistory.push({ hostMs: now, level });
    if (this.batteryHistory.length > 50) {
      this.batteryHistory.shift();
    }
    this.bumpCount('BATTERY');
    this.pushEvent({ type: 'BATTERY', level, ganTimestamp });
  }

  recordFacelets(info: {
    serial: number;
    facelets: string;
    state?: { CP: number[]; CO: number[]; EP: number[]; EO: number[] };
    ganTimestamp?: number;
  }): void {
    const now = Date.now();
    this.facelets = info.facelets;
    this.lastFaceletsPacket = {
      serial: info.serial,
      facelets: info.facelets,
      state: info.state,
      receivedAtMs: now,
    };
    this.bumpCount('FACELETS');
    this.pushEvent({
      type: 'FACELETS',
      serial: info.serial,
      facelets: info.facelets,
      state: info.state,
      ganTimestamp: info.ganTimestamp,
    });
  }

  recordMove(info: {
    faceIndex: number;
    face: string;
    directionRaw: number;
    move: string;
    serial: number;
    cubeTimestampMs: number | null;
    localTimestampMs: number | null;
    ganTimestamp?: number;
    nextFacelets?: string;
  }): void {
    const now = Date.now();
    const deltaFromPrevMoveMs =
      this.lastMoveHostMs !== null ? Math.max(0, now - this.lastMoveHostMs) : null;
    const deltaCubeTimestampMs =
      this.lastMoveCubeTs !== null && info.cubeTimestampMs !== null
        ? info.cubeTimestampMs - this.lastMoveCubeTs
        : null;
    this.lastMoveHostMs = now;
    if (info.cubeTimestampMs !== null) {
      this.lastMoveCubeTs = info.cubeTimestampMs;
    }
    this.lastActionHostMs = now;
    if (info.nextFacelets) {
      this.facelets = info.nextFacelets;
    }

    const gyroAtMove =
      this.lastRawGyro && this.lastRelGan && this.lastRelScreen && this.lastEulerDeg
        ? {
            raw: this.lastRawGyro,
            velocity: this.lastVelocity,
            relGan: this.lastRelGan,
            relScreen: this.lastRelScreen,
            eulerDeg: this.lastEulerDeg,
          }
        : null;

    this.bumpCount('MOVE');
    this.pushEvent({
      type: 'MOVE',
      faceIndex: info.faceIndex,
      face: info.face,
      directionRaw: info.directionRaw,
      move: info.move,
      serial: info.serial,
      cubeTimestampMs: info.cubeTimestampMs,
      localTimestampMs: info.localTimestampMs,
      ganTimestamp: info.ganTimestamp,
      deltaFromPrevMoveMs,
      deltaCubeTimestampMs,
      gyroAtMove,
    });
  }

  recordGyro(info: {
    raw: Quaternion;
    velocity?: AngularVelocity | null;
    zeroGyro: Quaternion | null;
    relGan: Quaternion;
    relScreen: Quaternion;
    ganTimestamp?: number;
  }): void {
    const now = Date.now();
    this.gyroRawPackets += 1;
    this.bumpCount('GYRO');

    if (this.lastGyroRawHostMs !== null) {
      const dt = now - this.lastGyroRawHostMs;
      if (dt > 0 && dt < 2000) {
        this.gyroIntervalsMs.push(dt);
        if (this.gyroIntervalsMs.length > 400) {
          this.gyroIntervalsMs.shift();
        }
      }
    }
    this.lastGyroRawHostMs = now;

    const rawRounded = roundQuat(info.raw);
    const relGanRounded = roundQuat(info.relGan);
    const relScreenRounded = roundQuat(info.relScreen);
    const eulerDeg = quaternionToEulerDeg(relScreenRounded);
    const velocity = info.velocity ?? null;

    this.zeroGyro = info.zeroGyro ? roundQuat(info.zeroGyro) : null;
    this.lastRawGyro = rawRounded;
    this.lastVelocity = velocity;
    this.lastRelGan = relGanRounded;
    this.lastRelScreen = relScreenRounded;
    this.lastEulerDeg = eulerDeg;

    const hasVelocity =
      velocity !== null && (velocity.x !== 0 || velocity.y !== 0 || velocity.z !== 0);
    const nearRecentAction = now - this.lastActionHostMs <= ACTIVE_WINDOW_AFTER_MOVE_MS;
    const quatChanged =
      this.lastRecordedGyroRaw === null ||
      quatMaxDelta(rawRounded, this.lastRecordedGyroRaw) >= IDLE_GYRO_QUAT_DELTA;
    const heartbeatDue =
      this.lastRecordedGyroHostMs === null ||
      now - this.lastRecordedGyroHostMs >= IDLE_GYRO_MIN_INTERVAL_MS;

    if (hasVelocity || nearRecentAction || quatChanged || heartbeatDue) {
      this.gyroRecordedPackets += 1;
      this.lastRecordedGyroHostMs = now;
      this.lastRecordedGyroRaw = rawRounded;
      this.pushEvent({
        type: 'GYRO',
        raw: rawRounded,
        velocity,
        relGan: relGanRounded,
        relScreen: relScreenRounded,
        eulerDeg,
        ganTimestamp: info.ganTimestamp,
      });
    } else {
      this.gyroDroppedIdlePackets += 1;
    }
  }

  recordRawGanHardwareOrFacelets(ev: GanCubeEvent): void {
    if (ev.type === 'HARDWARE') {
      this.recordHardware({
        hardwareName: ev.hardwareName,
        hardwareVersion: ev.hardwareVersion,
        softwareVersion: ev.softwareVersion,
        productDate: ev.productDate,
        gyroSupported: ev.gyroSupported,
        ganTimestamp: ev.timestamp,
      });
    } else if (ev.type === 'FACELETS') {
      this.recordFacelets({
        serial: ev.serial,
        facelets: ev.facelets,
        state: ev.state,
        ganTimestamp: ev.timestamp,
      });
    } else if (ev.type === 'BATTERY') {
      this.recordBattery(ev.batteryLevel, ev.timestamp);
    }
  }

  getEventCount(): number {
    return this.timeline.length;
  }

  buildSnapshot(appContext: Record<string, unknown> = {}): CubeTelemetrySnapshot {
    const now = Date.now();
    const sortedDt = [...this.gyroIntervalsMs].sort((a, b) => a - b);
    const gyroIntervalMs =
      sortedDt.length > 0
        ? {
            min: sortedDt[0]!,
            median: sortedDt[Math.floor(sortedDt.length / 2)]!,
            max: sortedDt[sortedDt.length - 1]!,
          }
        : null;
    const avgDt =
      sortedDt.length > 0
        ? sortedDt.reduce((acc, v) => acc + v, 0) / sortedDt.length
        : null;
    const gyroSampleRateHz =
      avgDt && avgDt > 0 ? Math.round((1000 / avgDt) * 10) / 10 : null;

    return {
      schemaVersion: 1,
      exportedAtIso: new Date(now).toISOString(),
      environment: {
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
        platform: typeof navigator !== 'undefined' ? navigator.platform : 'unknown',
        viewport:
          typeof window !== 'undefined'
            ? {
                width: window.innerWidth,
                height: window.innerHeight,
                dpr: window.devicePixelRatio || 1,
              }
            : null,
        webBluetoothAvailable:
          typeof navigator !== 'undefined' && 'bluetooth' in navigator,
      },
      appContext,
      connection: {
        ...this.connection,
        connectedDurationMs:
          this.connection.connectedAtMs !== null
            ? Math.max(0, now - this.connection.connectedAtMs)
            : null,
      },
      hardware: this.hardware,
      battery: {
        latestLevel: this.batteryLevel,
        history: [...this.batteryHistory],
      },
      currentState: {
        facelets: this.facelets,
        lastFaceletsPacket: this.lastFaceletsPacket,
        zeroGyro: this.zeroGyro,
        lastRawGyro: this.lastRawGyro,
        lastVelocity: this.lastVelocity,
        lastRelGan: this.lastRelGan,
        lastRelScreen: this.lastRelScreen,
        lastEulerDeg: this.lastEulerDeg,
      },
      stats: {
        eventCounts: { ...this.eventCounts },
        gyroRawPackets: this.gyroRawPackets,
        gyroRecordedPackets: this.gyroRecordedPackets,
        gyroDroppedIdlePackets: this.gyroDroppedIdlePackets,
        gyroSampleRateHz,
        gyroIntervalMs,
        timelineLength: this.timeline.length,
      },
      timeline: [...this.timeline],
    };
  }

  private bumpCount(type: string): void {
    this.eventCounts[type] = (this.eventCounts[type] ?? 0) + 1;
  }

  private pushEvent(
    event:
      | Omit<Extract<TelemetryTimelineEvent, { type: 'STATUS' }>, 'seq' | 'hostMs' | 'relMs'>
      | Omit<Extract<TelemetryTimelineEvent, { type: 'HARDWARE' }>, 'seq' | 'hostMs' | 'relMs'>
      | Omit<Extract<TelemetryTimelineEvent, { type: 'BATTERY' }>, 'seq' | 'hostMs' | 'relMs'>
      | Omit<Extract<TelemetryTimelineEvent, { type: 'FACELETS' }>, 'seq' | 'hostMs' | 'relMs'>
      | Omit<Extract<TelemetryTimelineEvent, { type: 'MOVE' }>, 'seq' | 'hostMs' | 'relMs'>
      | Omit<Extract<TelemetryTimelineEvent, { type: 'GYRO' }>, 'seq' | 'hostMs' | 'relMs'>
      | Omit<Extract<TelemetryTimelineEvent, { type: 'MARKER' }>, 'seq' | 'hostMs' | 'relMs'>,
  ): void {
    const hostMs = Date.now();
    const relMs =
      this.connection.connectedAtMs !== null
        ? Math.max(0, hostMs - this.connection.connectedAtMs)
        : 0;
    const entry = {
      ...event,
      seq: ++this.seq,
      hostMs,
      relMs,
    } as TelemetryTimelineEvent;

    this.timeline.push(entry);
    if (this.timeline.length > MAX_TIMELINE_EVENTS) {
      // Drop the oldest GYRO entry first so HARDWARE/BATTERY/FACELETS/MOVE/MARKER stay intact
      const oldestGyroIdx = this.timeline.findIndex((e) => e.type === 'GYRO');
      if (oldestGyroIdx >= 0) {
        this.timeline.splice(oldestGyroIdx, 1);
      } else {
        this.timeline.shift();
      }
    }
  }
}

export const cubeTelemetryRecorder = new CubeTelemetryRecorder();

export function downloadCubeTelemetryJson(appContext: Record<string, unknown> = {}): {
  filename: string;
  eventCount: number;
  snapshot: CubeTelemetrySnapshot;
} {
  const snapshot = cubeTelemetryRecorder.buildSnapshot(appContext);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const filename = `gan-i4-telemetry-${stamp}.json`;

  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return {
    filename,
    eventCount: snapshot.timeline.length,
    snapshot,
  };
}
