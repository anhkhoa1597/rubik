import { describe, expect, it } from 'vitest';
import {
  CubeTelemetryRecorder,
  ganToScreenQuaternion,
  computeRelativeQuaternion,
} from '../../src/modules/gan-ble';

describe('CubeTelemetryRecorder', () => {
  it('captures connection, hardware, battery, facelets, moves, gyro velocity, markers, and masks MAC', () => {
    const rec = new CubeTelemetryRecorder();
    rec.resetSession({
      isMock: false,
      deviceName: 'GAN-i4-1234',
      deviceMAC: 'AA:BB:CC:11:22:33',
      protocolDriver: 'GanGen4ProtocolDriver',
      commandCharUuid: '0000fff1',
      stateCharUuid: '0000fff2',
    });

    rec.recordHardware({
      hardwareName: 'GAN14ui',
      hardwareVersion: '4.1',
      softwareVersion: '4.2',
      productDate: '2025-06-01',
      gyroSupported: true,
    });
    rec.recordBattery(78);
    rec.recordFacelets({
      serial: 10,
      facelets: 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB',
      state: {
        CP: [0, 1, 2, 3, 4, 5, 6, 7],
        CO: [0, 0, 0, 0, 0, 0, 0, 0],
        EP: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
        EO: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      },
    });

    const zero = [0, 0, 0, 1] as const;
    rec.recordMarker('RESET_GYRO', { zeroGyro: [...zero] });

    const s = Math.SQRT1_2;
    const rawGan: [number, number, number, number] = [-s, 0, 0, s];
    const relGan = computeRelativeQuaternion(rawGan, [...zero]);
    const relScreen = ganToScreenQuaternion(relGan);
    rec.recordGyro({
      raw: rawGan,
      velocity: { x: 3, y: 0, z: -1 },
      zeroGyro: [...zero],
      relGan,
      relScreen,
      ganTimestamp: 12345,
    });

    rec.recordMove({
      faceIndex: 4,
      face: 'L',
      directionRaw: 0,
      move: 'L',
      serial: 11,
      cubeTimestampMs: 500,
      localTimestampMs: 1000,
      ganTimestamp: 12360,
    });

    const snap = rec.buildSnapshot({ gyroEnabled: true, topFace: 'U' });

    expect(snap.schemaVersion).toBe(1);
    expect(snap.connection.macPrefix).toBe('AA:BB:CC:XX:XX:XX');
    expect(snap.connection.hasMac).toBe(true);
    expect(snap.connection.protocolDriver).toBe('GanGen4ProtocolDriver');
    expect(snap.hardware?.hardwareName).toBe('GAN14ui');
    expect(snap.hardware?.productDate).toBe('2025-06-01');
    expect(snap.battery.latestLevel).toBe(78);
    expect(snap.currentState.lastFaceletsPacket?.state?.CP).toHaveLength(8);
    expect(snap.currentState.lastVelocity).toEqual({ x: 3, y: 0, z: -1 });
    expect(snap.currentState.lastEulerDeg?.x).toBe(90);

    const moveEvt = snap.timeline.find((e) => e.type === 'MOVE');
    expect(moveEvt).toBeDefined();
    if (moveEvt && moveEvt.type === 'MOVE') {
      expect(moveEvt.move).toBe('L');
      expect(moveEvt.gyroAtMove?.velocity).toEqual({ x: 3, y: 0, z: -1 });
    }
    expect(snap.stats.gyroRawPackets).toBe(1);
    expect(snap.stats.gyroRecordedPackets).toBe(1);
  });
});
