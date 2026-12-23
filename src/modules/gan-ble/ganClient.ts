import type { Subscription } from 'rxjs';
import type {
  GanCubeConnection,
  GanCubeEvent,
  MacAddressProvider,
} from 'gan-web-bluetooth';
import {
  SOLVED_FACELETS,
  applyMove,
  type FaceChar,
  type Quaternion,
} from '../cube-engine';
import {
  GAN_Z2_QUAT,
  SCREEN_Z2_QUAT,
  computeRelativeQuaternion,
  ganToScreenQuaternion,
  invertQuaternion,
  multiplyQuaternions,
  normalizeMacAddress,
  normalizeQuaternion,
  type ConnectionStatus,
  type MacProviderDeps,
  type QuarterDirection,
  type SmartCubeClient,
  type SmartCubeEvent,
  type SmartCubeListener,
} from './types';
import { cubeTelemetryRecorder } from './telemetryRecorder';

const GAN_FACE_INDEX: readonly FaceChar[] = ['U', 'R', 'F', 'D', 'L', 'B'];

export function createMacAddressProvider(deps: MacProviderDeps): MacAddressProvider {
  return async (device, isFallbackCall) => {
    const name = device.name ?? 'GAN Smart Cube';
    const cached = await deps.lookupMac(name, device.id);
    if (cached) {
      return normalizeMacAddress(cached);
    }
    // First pass: return null to allow automatic watchAdvertisements MAC discovery
    if (!isFallbackCall) {
      return null;
    }
    // Fallback pass: prompt user once for MAC address and cache normalized result
    const entered = await deps.requestManualMac(name);
    if (!entered) return null;
    const normalized = normalizeMacAddress(entered);
    if (!normalized) return null;
    await deps.saveMac(name, normalized, device.id);
    return normalized;
  };
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export class GanBleClient implements SmartCubeClient {
  private connection: GanCubeConnection | null = null;
  private sub: Subscription | null = null;
  private listeners = new Set<SmartCubeListener>();
  private status: ConnectionStatus = 'disconnected';
  private facelets: string = SOLVED_FACELETS;
  private deviceInfo: { name: string; macAddress: string } | null = null;
  private lastRawGyro: Quaternion | null = null;
  private zeroGyro: Quaternion | null = null;
  private lastBatteryLevel: number | null = null;
  private commandQueue: Promise<void> = Promise.resolve();
  private batteryRetryTimer: number | null = null;
  private batteryPollTimer: number | null = null;
  private pendingFaceletsTimer: number | null = null;
  private appliedSerial: number | null = null;
  private pendingFacelets: { serial: number; facelets: string } | null = null;
  private forceNextFaceletsEmit = true;
  private lastMoveHostMs = 0;
  private visibilityListener: (() => void) | null = null;
  private macProvider?: MacAddressProvider;

  constructor(macDeps?: MacProviderDeps) {
    if (macDeps) {
      this.macProvider = createMacAddressProvider(macDeps);
    }
  }

  private emit(event: SmartCubeEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private setStatus(status: ConnectionStatus, error?: string): void {
    this.status = status;
    this.emit({ type: 'STATUS', status, error });
  }

  async connect(): Promise<void> {
    if (!isWebBluetoothSupported()) {
      const msg =
        'Trình duyệt này chưa hỗ trợ Web Bluetooth. Hãy dùng Chrome/Edge (Android/Laptop) hoặc Bluefy (iOS).';
      this.setStatus('error', msg);
      throw new Error(msg);
    }

    await this.disconnect();
    this.setStatus('connecting');

    try {
      const { connectGanCube } = await import('gan-web-bluetooth');
      const conn = await connectGanCube(this.macProvider);
      this.connection = conn;
      this.deviceInfo = {
        name: conn.deviceName || 'GAN i4',
        macAddress: conn.deviceMAC || '',
      };

      const rawConn = conn as unknown as {
        driver?: { constructor?: { name?: string } };
        commandCharacteristic?: { uuid?: string };
        stateCharacteristic?: { uuid?: string };
      };
      cubeTelemetryRecorder.resetSession({
        isMock: false,
        deviceName: this.deviceInfo.name,
        deviceMAC: this.deviceInfo.macAddress,
        protocolDriver: rawConn.driver?.constructor?.name ?? null,
        commandCharUuid: rawConn.commandCharacteristic?.uuid ?? null,
        stateCharUuid: rawConn.stateCharacteristic?.uuid ?? null,
      });

      this.sub = conn.events$.subscribe({
        next: (ev) => this.ingestGanEvent(ev),
        error: (err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          this.setStatus('error', msg);
        },
        complete: () => {
          this.cleanupConnection();
          this.setStatus('disconnected');
        },
      });

      this.setStatus('connected');

      // Send initial GATT commands SEQUENTIALLY so Web Bluetooth never drops REQUEST_BATTERY
      // due to concurrent writeValue collisions ("GATT operation already in progress")!
      void this.sendCommandQueued({ type: 'REQUEST_HARDWARE' }, 40);
      void this.sendCommandQueued({ type: 'REQUEST_BATTERY' }, 140);
      void this.sendCommandQueued({ type: 'REQUEST_FACELETS' }, 140);

      if (typeof window !== 'undefined') {
        this.batteryRetryTimer = window.setTimeout(() => {
          if (this.connection && this.lastBatteryLevel === null) {
            void this.sendCommandQueued({ type: 'REQUEST_BATTERY' }, 0);
          }
        }, 1500);
        this.batteryPollTimer = window.setInterval(() => {
          // Only poll battery while the cube is idle (>= 3s since last move) so background
          // GATT writes NEVER collide with GanGen4ProtocolDriver's 0xD1 move-history recovery!
          if (this.connection && Date.now() - this.lastMoveHostMs >= 3000) {
            void this.sendCommandQueued({ type: 'REQUEST_BATTERY' }, 0);
          }
        }, 60_000);
        if (typeof document !== 'undefined') {
          this.visibilityListener = () => {
            if (document.visibilityState === 'visible' && this.connection) {
              this.forceNextFaceletsEmit = true;
              void this.sendCommandQueued({ type: 'REQUEST_FACELETS' }, 60);
            }
          };
          document.addEventListener('visibilitychange', this.visibilityListener);
        }
      }
    } catch (err: unknown) {
      this.cleanupConnection();
      const msg = err instanceof Error ? err.message : 'Không thể kết nối GAN i4';
      this.setStatus('error', msg);
      throw err;
    }
  }

  private clearPendingFacelets(): void {
    if (this.pendingFaceletsTimer !== null) {
      globalThis.clearTimeout(this.pendingFaceletsTimer);
      this.pendingFaceletsTimer = null;
    }
    this.pendingFacelets = null;
  }

  private flushPendingFacelets(): void {
    if (this.pendingFaceletsTimer !== null) {
      globalThis.clearTimeout(this.pendingFaceletsTimer);
      this.pendingFaceletsTimer = null;
    }
    const pending = this.pendingFacelets;
    this.pendingFacelets = null;
    if (!pending) return;

    this.appliedSerial = pending.serial;
    this.facelets = pending.facelets;
    this.forceNextFaceletsEmit = false;
    this.emit({
      type: 'FACELETS',
      facelets: pending.facelets,
      serial: pending.serial,
    });
  }

  /**
   * Processes raw `gan-web-bluetooth` protocol events with mod-256 serial reconciliation:
   * - Filters stale/duplicate `MOVE` events whose serial is already reflected in `facelets`.
   * - Ignores stale out-of-order 1Hz `0xED FACELETS` packets behind our latest applied move.
   * - Holds ahead `0xED FACELETS` packets briefly (`320ms`) while `0xD1` recovers missed
   *   `M / S / E` simultaneous-burst moves so recovered moves are NEVER double-applied onto
   *   an already-snapped `SOLVED_FACELETS`, yet authoritatively snaps & completes the solve
   *   if `0xD1` recovery never arrives.
   */
  ingestGanEvent(ev: GanCubeEvent): void {
    switch (ev.type) {
      case 'MOVE': {
        const face = GAN_FACE_INDEX[ev.face];
        if (!face) return;

        const hasSerial = typeof ev.serial === 'number';
        const serial8 = hasSerial ? ev.serial & 0xff : null;

        if (serial8 !== null && this.appliedSerial !== null) {
          const step = (serial8 - this.appliedSerial) & 0xff;
          // Stale or duplicate move whose serial was already snapped via FACELETS -> skip!
          if (step === 0 || step >= 128) {
            return;
          }
        }
        if (serial8 !== null) {
          this.appliedSerial = serial8;
        }

        const direction: QuarterDirection = ev.direction === 0 ? 1 : -1;
        const move = direction === 1 ? face : `${face}'`;
        try {
          this.facelets = applyMove(this.facelets, move);
        } catch {
          // Keep last valid facelets
        }

        const hostNowMs = Date.now();
        this.lastMoveHostMs = hostNowMs;
        cubeTelemetryRecorder.recordMove({
          faceIndex: ev.face,
          face,
          directionRaw: ev.direction,
          move,
          serial: ev.serial,
          cubeTimestampMs: ev.cubeTimestamp,
          localTimestampMs: ev.localTimestamp,
          ganTimestamp: ev.timestamp,
          nextFacelets: this.facelets,
        });
        this.emit({
          type: 'MOVE',
          face,
          direction,
          move,
          cubeTimestampMs: ev.cubeTimestamp,
          // Always use a single consistent epoch clock (Date.now()).
          // gan-web-bluetooth's ev.localTimestamp uses performance.now() (~60,000ms) and is null
          // on recovered missed moves (0xD1 MOVE_HISTORY), so mixing it with Date.now() caused
          // 1.79-billion-second phase duration spikes!
          hostTimestampMs: hostNowMs,
          serial: ev.serial,
        });

        // If we were holding an ahead 0xED FACELETS snapshot waiting for 0xD1 moves,
        // check whether our move stream has caught up to (or passed) that snapshot's serial!
        if (this.pendingFacelets !== null && this.appliedSerial !== null) {
          const remaining = (this.pendingFacelets.serial - this.appliedSerial) & 0xff;
          if (remaining === 0 || remaining >= 128) {
            const snap = this.pendingFacelets;
            this.clearPendingFacelets();
            if (remaining === 0 && snap.facelets !== this.facelets) {
              // Self-heal any sticker mismatch once serial caught up cleanly
              this.facelets = snap.facelets;
              this.forceNextFaceletsEmit = false;
              this.emit({
                type: 'FACELETS',
                facelets: snap.facelets,
                serial: snap.serial,
              });
            }
          }
        }
        break;
      }
      case 'FACELETS': {
        cubeTelemetryRecorder.recordRawGanHardwareOrFacelets(ev);
        if (!ev.facelets || ev.facelets.length !== 54) return;

        const hasSerial = typeof ev.serial === 'number';
        const serial8 = hasSerial ? ev.serial & 0xff : null;

        // First authoritative FACELETS on connect/reset, or protocol without serial tracking
        if (this.appliedSerial === null || serial8 === null) {
          this.clearPendingFacelets();
          this.appliedSerial = serial8;
          this.facelets = ev.facelets;
          this.forceNextFaceletsEmit = false;
          this.emit({
            type: 'FACELETS',
            facelets: ev.facelets,
            serial: ev.serial,
          });
          return;
        }

        const aheadDiff = (serial8 - this.appliedSerial) & 0xff;

        // Stale out-of-order 1Hz FACELETS behind our latest applied move -> ignore!
        // (Prevents rewinding facelets backwards by 1-2 moves during fast M/S/E bursts.)
        if (aheadDiff >= 192) {
          return;
        }

        // Exact serial match with our last applied move
        if (aheadDiff === 0) {
          this.clearPendingFacelets();
          const drifted = ev.facelets !== this.facelets;
          if (drifted || this.forceNextFaceletsEmit) {
            this.facelets = ev.facelets;
            this.forceNextFaceletsEmit = false;
            this.emit({
              type: 'FACELETS',
              facelets: ev.facelets,
              serial: ev.serial,
            });
          }
          return;
        }

        // FACELETS is slightly ahead of applied moves (1..64 moves): 0xD1 move-history recovery
        // is likely in flight! Hold for 320ms so recovered MOVE packets apply cleanly without
        // double-application; if recovery doesn't arrive in time, snap authoritatively!
        if (aheadDiff >= 1 && aheadDiff <= 64) {
          this.pendingFacelets = { serial: serial8, facelets: ev.facelets };
          if (this.pendingFaceletsTimer !== null) {
            globalThis.clearTimeout(this.pendingFaceletsTimer);
          }
          this.pendingFaceletsTimer = globalThis.setTimeout(() => {
            this.flushPendingFacelets();
          }, 320) as unknown as number;
          return;
        }

        // Huge serial jump (>64 moves out of sync): snap immediately
        this.clearPendingFacelets();
        this.appliedSerial = serial8;
        this.facelets = ev.facelets;
        this.forceNextFaceletsEmit = false;
        this.emit({
          type: 'FACELETS',
          facelets: ev.facelets,
          serial: ev.serial,
        });
        break;
      }
      case 'GYRO': {
        const raw = normalizeQuaternion([
          ev.quaternion.x,
          ev.quaternion.y,
          ev.quaternion.z,
          ev.quaternion.w,
        ]);
        this.lastRawGyro = raw;
        const relGan = computeRelativeQuaternion(raw, this.zeroGyro);
        const relScreen = ganToScreenQuaternion(relGan);
        cubeTelemetryRecorder.recordGyro({
          raw: [ev.quaternion.x, ev.quaternion.y, ev.quaternion.z, ev.quaternion.w],
          velocity: ev.velocity ?? null,
          zeroGyro: this.zeroGyro,
          relGan,
          relScreen,
          ganTimestamp: ev.timestamp,
        });
        this.emit({
          type: 'GYRO',
          quaternion: relScreen,
          rawQuaternion: raw,
        });
        break;
      }
      case 'BATTERY': {
        this.lastBatteryLevel = ev.batteryLevel;
        cubeTelemetryRecorder.recordRawGanHardwareOrFacelets(ev);
        this.emit({ type: 'BATTERY', level: ev.batteryLevel });
        break;
      }
      case 'HARDWARE': {
        const hwName = ev.hardwareName ?? this.deviceInfo?.name ?? 'GAN i4';
        const inferredGyro = Boolean(ev.gyroSupported) || /^GANi4/i.test(hwName);
        cubeTelemetryRecorder.recordHardware({
          hardwareName: ev.hardwareName,
          hardwareVersion: ev.hardwareVersion,
          softwareVersion: ev.softwareVersion,
          productDate: ev.productDate,
          gyroSupported: inferredGyro,
          ganTimestamp: ev.timestamp,
        });
        this.emit({
          type: 'HARDWARE',
          name: hwName,
          macAddress: this.deviceInfo?.macAddress ?? '',
          hardwareVersion: ev.hardwareVersion,
          softwareVersion: ev.softwareVersion,
          gyroSupported: inferredGyro,
        });
        break;
      }
      case 'DISCONNECT': {
        cubeTelemetryRecorder.recordStatus('disconnected');
        this.cleanupConnection();
        this.setStatus('disconnected');
        break;
      }
    }
  }

  private sendCommandQueued(
    command: Parameters<GanCubeConnection['sendCubeCommand']>[0],
    delayBeforeMs = 90,
  ): Promise<void> {
    const task = this.commandQueue.then(async () => {
      if (delayBeforeMs > 0) {
        await new Promise<void>((r) => setTimeout(r, delayBeforeMs));
      }
      if (!this.connection) return;
      try {
        await this.connection.sendCubeCommand(command);
        cubeTelemetryRecorder.recordMarker('CMD_OK', { command: command.type });
      } catch (err: unknown) {
        cubeTelemetryRecorder.recordMarker('CMD_ERR', {
          command: command.type,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
    this.commandQueue = task.catch(() => {});
    return task;
  }

  private cleanupConnection(): void {
    if (this.batteryRetryTimer !== null) {
      window.clearTimeout(this.batteryRetryTimer);
      this.batteryRetryTimer = null;
    }
    if (this.batteryPollTimer !== null) {
      window.clearInterval(this.batteryPollTimer);
      this.batteryPollTimer = null;
    }
    this.clearPendingFacelets();
    if (this.visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
    this.appliedSerial = null;
    this.forceNextFaceletsEmit = true;
    this.lastMoveHostMs = 0;
    this.sub?.unsubscribe();
    this.sub = null;
    this.connection = null;
    this.lastBatteryLevel = null;
    this.commandQueue = Promise.resolve();
  }

  async disconnect(): Promise<void> {
    const conn = this.connection;
    this.cleanupConnection();
    if (conn) {
      try {
        await conn.disconnect();
      } catch {
        // Ignore disconnect errors on already-closed devices
      }
    }
    this.zeroGyro = null;
    this.lastRawGyro = null;
    if (this.status !== 'disconnected') {
      this.setStatus('disconnected');
    }
  }

  async resetCube(): Promise<void> {
    this.clearPendingFacelets();
    this.appliedSerial = null;
    this.forceNextFaceletsEmit = true;
    this.facelets = SOLVED_FACELETS;
    cubeTelemetryRecorder.recordMarker('RESET_CUBE');
    if (this.connection) {
      await this.sendCommandQueued({ type: 'REQUEST_RESET' }, 0);
    }
    this.emit({ type: 'FACELETS', facelets: SOLVED_FACELETS, serial: 0 });
  }

  resetGyro(referenceTop: 'U' | 'D' = 'U'): void {
    const targetScreenQuat: Quaternion = referenceTop === 'D' ? SCREEN_Z2_QUAT : [0, 0, 0, 1];
    if (this.lastRawGyro) {
      this.zeroGyro =
        referenceTop === 'D'
          ? multiplyQuaternions(this.lastRawGyro, invertQuaternion(GAN_Z2_QUAT))
          : this.lastRawGyro;
    }
    cubeTelemetryRecorder.recordMarker('RESET_GYRO', {
      referenceTop,
      zeroGyro: this.zeroGyro,
      lastRawGyro: this.lastRawGyro,
    });
    this.emit({
      type: 'GYRO',
      quaternion: targetScreenQuat,
      rawQuaternion: this.lastRawGyro ?? [0, 0, 0, 1],
    });
  }

  async requestBattery(): Promise<void> {
    if (this.connection) {
      await this.sendCommandQueued({ type: 'REQUEST_BATTERY' }, 0);
    }
  }

  async requestFacelets(): Promise<void> {
    this.forceNextFaceletsEmit = true;
    if (this.connection) {
      await this.sendCommandQueued({ type: 'REQUEST_FACELETS' }, 0);
    }
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  getFacelets(): string {
    return this.facelets;
  }

  getDeviceInfo(): { name: string; macAddress: string } | null {
    return this.deviceInfo;
  }

  subscribe(listener: SmartCubeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
