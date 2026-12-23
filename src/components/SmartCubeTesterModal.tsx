import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bluetooth,
  CheckCircle2,
  Compass,
  FlaskConical,
  Power,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  Cube3D,
  detectGyroAxisRotation,
  detectWideMoveWithGyro,
  detectWideOrSlicePair,
  getLiveGyro,
  quaternionToEulerDeg,
  subscribeLiveGyro,
  type EulerAnglesDeg,
  type Quaternion,
  type WholeCubeRotation,
  type WideOrSliceMove,
} from '../modules/cube-engine';
import { MockGanCubeClient } from '../modules/gan-ble';
import { useAppStore } from '../stores/useAppStore';

const FACE_TURNS: readonly string[] = [
  'U',
  "U'",
  'R',
  "R'",
  'F',
  "F'",
  'D',
  "D'",
  'L',
  "L'",
  'B',
  "B'",
];

const WIDE_MOVES: readonly WideOrSliceMove[] = [
  'r',
  "r'",
  'l',
  "l'",
  'u',
  "u'",
  'd',
  "d'",
  'f',
  "f'",
  'b',
  "b'",
];

const SLICE_MOVES: readonly WideOrSliceMove[] = ['M', "M'", 'E', "E'", 'S', "S'"];
const GYRO_ROTATIONS: readonly WholeCubeRotation[] = ['x', "x'", 'y', "y'", 'z', "z'"];

interface MoveLogRow {
  id: number;
  move: string;
  deltaMs: number | null;
  compoundLabel: string | null;
  timestampMs: number;
}

let logSeq = 0;

function GyroAxisBar({
  label,
  axisColor,
  deg,
}: {
  label: string;
  axisColor: string;
  deg: number;
}) {
  const clamped = Math.max(-180, Math.min(180, deg));
  const pct = ((clamped + 180) / 360) * 100;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between font-mono-tabular text-xs">
        <span className="font-semibold" style={{ color: axisColor }}>
          {label}
        </span>
        <span className="text-[var(--color-foreground)]">
          {deg > 0 ? `+${deg}°` : `${deg}°`}
        </span>
      </div>
      <div className="relative h-2.5 rounded-full bg-[var(--color-background)] border border-[var(--color-border)] overflow-hidden">
        {/* Center zero line */}
        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-[var(--color-border-strong)]" />
        {/* Indicator fill from center */}
        <div
          style={{
            left: clamped >= 0 ? '50%' : `${pct}%`,
            width: `${Math.abs(clamped) / 3.6}%`,
            backgroundColor: axisColor,
          }}
          className="absolute top-0 bottom-0 rounded-full transition-all duration-75"
        />
      </div>
    </div>
  );
}

export function SmartCubeTesterModal() {
  const {
    testerModalOpen,
    setTesterModalOpen,
    connectionStatus,
    deviceName,
    batteryLevel,
    isMockCube,
    client,
    facelets,
    lastCubeMove,
    gyroStraightFront,
    settings,
    connectSmartCube,
    disconnectSmartCube,
    resetCubeState,
    resetGyro,
    setGyroEnabled,
    registerMoveListener,
  } = useAppStore(
    useShallow((s) => ({
      testerModalOpen: s.testerModalOpen,
      setTesterModalOpen: s.setTesterModalOpen,
      connectionStatus: s.connectionStatus,
      deviceName: s.deviceName,
      batteryLevel: s.batteryLevel,
      isMockCube: s.isMockCube,
      client: s.client,
      facelets: s.facelets,
      lastCubeMove: s.lastCubeMove,
      gyroStraightFront: s.gyroStraightFront,
      settings: s.settings,
      connectSmartCube: s.connectSmartCube,
      disconnectSmartCube: s.disconnectSmartCube,
      resetCubeState: s.resetCubeState,
      resetGyro: s.resetGyro,
      setGyroEnabled: s.setGyroEnabled,
      registerMoveListener: s.registerMoveListener,
    })),
  );

  const [moveCounts, setMoveCounts] = useState<Record<string, number>>({});
  const [compoundHits, setCompoundHits] = useState<Record<string, number>>({});
  const [gyroHits, setGyroHits] = useState<Record<string, number>>({});
  const [lastMove, setLastMove] = useState<string | null>(null);
  const [lastCompound, setLastCompound] = useState<string | null>(null);
  const [lastGyroRot, setLastGyroRot] = useState<WholeCubeRotation | null>(null);
  const [log, setLog] = useState<MoveLogRow[]>([]);
  const [mockQuatOverride, setMockQuatOverride] = useState<Quaternion | null>(null);
  const [liveGyroUi, setLiveGyroUi] = useState<Quaternion | null>(() => getLiveGyro());

  const prevMoveRef = useRef<{ move: string; ts: number } | null>(null);
  const gyroBaselineRef = useRef<EulerAnglesDeg>({ x: 0, y: 0, z: 0 });
  const gyroHistoryRef = useRef<{ ts: number; q: Quaternion }[]>([]);
  const latestQuatRef = useRef<Quaternion | null>(null);
  const suppressGyroRotUntilRef = useRef<number>(0);
  const lastUiGyroPushRef = useRef<number>(0);

  const activeQuat = settings.gyroEnabled ? (mockQuatOverride ?? liveGyroUi) : null;
  const euler = useMemo(() => quaternionToEulerDeg(activeQuat), [activeQuat]);

  // Subscribe to full-rate live gyro stream for accurate wide-move detection,
  // while throttling numeric gauge UI updates (~20Hz) so Cube3D stays locked at 120fps!
  useEffect(() => {
    if (!testerModalOpen || !settings.gyroEnabled) return;
    const initial = getLiveGyro();
    if (initial) {
      latestQuatRef.current = initial;
      setLiveGyroUi(initial);
    }
    return subscribeLiveGyro((q) => {
      latestQuatRef.current = q;
      const now = Date.now();
      if (q) {
        const list = gyroHistoryRef.current;
        list.push({ ts: now, q });
        while (list.length > 0 && now - list[0]!.ts > 650) {
          list.shift();
        }
      }
      if (now - lastUiGyroPushRef.current >= 50 || q === null) {
        lastUiGyroPushRef.current = now;
        setLiveGyroUi(q);
      }
    });
  }, [testerModalOpen, settings.gyroEnabled]);

  // Also feed mock override changes into history
  useEffect(() => {
    if (!mockQuatOverride) return;
    latestQuatRef.current = mockQuatOverride;
    const now = Date.now();
    const list = gyroHistoryRef.current;
    list.push({ ts: now, q: mockQuatOverride });
    while (list.length > 0 && now - list[0]!.ts > 650) {
      list.shift();
    }
  }, [mockQuatOverride]);

  // Listen to live smart cube move stream while Tester is open
  useEffect(() => {
    if (!testerModalOpen) return;
    let pendingWideTimer: number | null = null;
    let pendingWideInfo: { wide: WideOrSliceMove | null; rowId: number } | null = null;

    const cancelPendingWide = () => {
      if (pendingWideTimer !== null) {
        window.clearTimeout(pendingWideTimer);
        pendingWideTimer = null;
      }
      pendingWideInfo = null;
    };

    const recordWideHit = (wide: WideOrSliceMove, rawMove: string, rowId: number) => {
      const label = `${wide} (${rawMove} + Gyro)`;
      suppressGyroRotUntilRef.current = Date.now() + 450;
      gyroBaselineRef.current = quaternionToEulerDeg(latestQuatRef.current);
      setLastCompound(label);
      setCompoundHits((h) => ({ ...h, [wide]: (h[wide] ?? 0) + 1 }));
      setLog((rows) =>
        rows.map((r) => (r.id === rowId ? { ...r, compoundLabel: label } : r)),
      );
    };

    const unsub = registerMoveListener((ev) => {
      const prev = prevMoveRef.current;
      const deltaMs = prev ? Math.max(0, Math.round(ev.hostTimestampMs - prev.ts)) : null;

      const now = Date.now();
      const history = gyroHistoryRef.current;
      const beforeSample =
        [...history].reverse().find((s) => now - s.ts >= 80 && now - s.ts <= 450) ??
        history[0] ??
        null;

      // Check opposite-face Slice pairs (M/M'/E/E'/S/S') FIRST before single-face + gyro wide moves,
      // requiring either core gyro rotation (>= 36°) or simultaneous hardware tick (<= 45ms) so
      // two independent side turns (e.g. L + R' 80ms apart in Cross) are never misread as M'!
      const rawPair =
        prev && deltaMs !== null ? detectWideOrSlicePair(prev.move, ev.move, deltaMs, 180) : null;
      let compound = rawPair;
      if (rawPair && deltaMs !== null) {
        if (beforeSample && latestQuatRef.current) {
          const b = beforeSample.q;
          const a = latestQuatRef.current;
          const dot = Math.abs(b[0] * a[0] + b[1] * a[1] + b[2] * a[2] + b[3] * a[3]);
          const coreDeg = (2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI;
          if (coreDeg < 36) {
            compound = null;
          }
        } else if (deltaMs > 45) {
          compound = null;
        }
      }

      setLastMove(ev.move);
      setMoveCounts((c) => ({ ...c, [ev.move]: (c[ev.move] ?? 0) + 1 }));

      const rowId = ++logSeq;
      let compoundLabel: string | null = null;

      if (compound) {
        // Slice pair completed (e.g. L' + R = M, D' + U = E, F' + B = S)!
        // Cancel any pending delayed wide check on the first half of the slice pair.
        const prevRowId = pendingWideInfo?.rowId ?? null;
        const prevWide = pendingWideInfo?.wide ?? null;
        cancelPendingWide();
        // Reset prevMoveRef so M2 (4 moves) registers cleanly as 2 separate M hits!
        prevMoveRef.current = null;
        suppressGyroRotUntilRef.current = now + 450;
        gyroBaselineRef.current = quaternionToEulerDeg(latestQuatRef.current);

        compoundLabel = `${compound.slice} (${prev!.move} + ${ev.move})`;
        setLastCompound(compoundLabel);
        setCompoundHits((h) => {
          const next = { ...h, [compound.slice]: (h[compound.slice] ?? 0) + 1 };
          // Undo an immediate wide mis-fire from the first move of this slice pair if it happened
          if (prevWide && (next[prevWide] ?? 0) > 0) {
            next[prevWide] = next[prevWide]! - 1;
            if (next[prevWide] === 0) delete next[prevWide];
          }
          return next;
        });
        if (prevRowId !== null) {
          setLog((rows) =>
            rows.map((r) => (r.id === prevRowId ? { ...r, compoundLabel: `↳ ${compound.slice}` } : r)),
          );
        }
      } else {
        cancelPendingWide();
        prevMoveRef.current = { move: ev.move, ts: ev.hostTimestampMs };

        const immediateWide = detectWideMoveWithGyro(
          ev.move,
          beforeSample?.q ?? null,
          latestQuatRef.current,
          36,
        );

        if (immediateWide) {
          compoundLabel = `${immediateWide} (${ev.move} + Gyro)`;
          pendingWideInfo = { wide: immediateWide, rowId };
          suppressGyroRotUntilRef.current = now + 450;
          gyroBaselineRef.current = quaternionToEulerDeg(latestQuatRef.current);
          setLastCompound(compoundLabel);
          setCompoundHits((h) => ({ ...h, [immediateWide]: (h[immediateWide] ?? 0) + 1 }));
        } else if (beforeSample) {
          // Check 220ms later for single-face + gyro wide turn (r = L + x, u = D + y, f = B + z)
          pendingWideInfo = { wide: null, rowId };
          pendingWideTimer = window.setTimeout(() => {
            pendingWideTimer = null;
            const delayedWide = detectWideMoveWithGyro(
              ev.move,
              beforeSample.q,
              latestQuatRef.current,
              34,
            );
            if (delayedWide) {
              pendingWideInfo = { wide: delayedWide, rowId };
              recordWideHit(delayedWide, ev.move, rowId);
            }
          }, 220);
        }
      }

      setLog((rows) => [
        {
          id: rowId,
          move: ev.move,
          deltaMs,
          compoundLabel,
          timestampMs: ev.hostTimestampMs,
        },
        ...rows.slice(0, 29),
      ]);
    });

    return () => {
      unsub();
      cancelPendingWide();
    };
  }, [testerModalOpen, registerMoveListener]);

  // Track whole-cube x/y/z rotations via Gyro Euler delta (suppressed right after wide move r/u/l)
  useEffect(() => {
    if (!testerModalOpen || !settings.gyroEnabled) return;
    if (Date.now() < suppressGyroRotUntilRef.current) {
      gyroBaselineRef.current = euler;
      return;
    }
    const rot = detectGyroAxisRotation(euler, gyroBaselineRef.current, 55);
    if (rot) {
      gyroBaselineRef.current = euler;
      setLastGyroRot(rot);
      setGyroHits((h) => ({ ...h, [rot]: (h[rot] ?? 0) + 1 }));
    }
  }, [testerModalOpen, settings.gyroEnabled, euler]);

  if (!testerModalOpen) return null;

  const testedFaceCount = new Set(
    Object.keys(moveCounts).map((m) => m[0] ?? ''),
  ).size;
  const testedCompoundCount = Object.keys(compoundHits).length;
  const testedGyroAxesCount = new Set(
    Object.keys(gyroHits).map((r) => r[0] ?? ''),
  ).size;

  const recentDeltas = log
    .slice(0, 10)
    .map((r) => r.deltaMs)
    .filter((d): d is number => d !== null && d > 0 && d < 2000);
  const liveTps =
    recentDeltas.length > 0
      ? (1000 / (recentDeltas.reduce((a, b) => a + b, 0) / recentDeltas.length)).toFixed(1)
      : '0.0';

  const handleClearStats = () => {
    setMoveCounts({});
    setCompoundHits({});
    setGyroHits({});
    setLastMove(null);
    setLastCompound(null);
    setLastGyroRot(null);
    setLog([]);
    prevMoveRef.current = null;
    setMockQuatOverride(null);
    gyroBaselineRef.current = euler;
  };

  const handleZeroGyro = () => {
    resetGyro();
    setMockQuatOverride(null);
    gyroBaselineRef.current = { x: 0, y: 0, z: 0 };
  };

  const handleMockTestAction = async (kind: 'faces' | 'wideR' | 'wideU' | 'gyroXYZ') => {
    let mock = client instanceof MockGanCubeClient ? client : null;
    if (!mock) {
      await connectSmartCube(true);
      const next = useAppStore.getState().client;
      mock = next instanceof MockGanCubeClient ? next : null;
    }
    if (!mock) return;

    const now = Date.now();
    if (kind === 'faces') {
      mock.emitAlg("U R F D L B B' L' D' F' R' U'", { startTimestampMs: now, stepMs: 260 });
    } else if (kind === 'wideR') {
      // Rapid opposite pair R + L' (<120ms) -> registers r / l' / M'!
      mock.emitQuarterMove('R', 1, now);
      mock.emitQuarterMove('L', -1, now + 45);
    } else if (kind === 'wideU') {
      // Rapid opposite pair U + D' (<120ms) -> registers u / d' / E'!
      mock.emitQuarterMove('U', 1, now);
      mock.emitQuarterMove('D', -1, now + 45);
    } else if (kind === 'gyroXYZ') {
      if (!settings.gyroEnabled) {
        await setGyroEnabled(true);
      }
      // Step quaternion across WCA +x (+90°), +y (+90°), +z (+90°) in screen frame
      const s = Math.SQRT1_2;
      setMockQuatOverride([s, 0, 0, s]); // +90° WCA x
      window.setTimeout(() => setMockQuatOverride([0, -s, 0, s]), 350); // +90° WCA y
      window.setTimeout(() => setMockQuatOverride([0, 0, s, s]), 700); // +90° WCA z
      window.setTimeout(() => setMockQuatOverride([0, 0, 0, 1]), 1100);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="smart-tester-title"
    >
      <div
        className="w-full sm:max-w-2xl h-[94dvh] sm:max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-[var(--color-border-strong)] bg-[var(--color-background)] p-4 sm:p-5 flex flex-col gap-4 shadow-2xl"
        style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-10 w-10 rounded-xl bg-[var(--color-accent)]/15 text-[var(--color-accent)] inline-flex items-center justify-center shrink-0">
              <Activity className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 id="smart-tester-title" className="text-base font-semibold truncate">
                Test Smart Rubik (Gyro &amp; Turn)
              </h2>
              <p className="font-mono-tabular text-[11px] text-[var(--color-muted-foreground)] truncate">
                {connectionStatus === 'connected'
                  ? `${deviceName ?? 'GAN i4'} · Pin ${batteryLevel ?? '--'}% · Chế độ đo trực tiếp`
                  : 'Chưa kết nối — bấm Kết nối GAN i4 hoặc Bật Mock'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setTesterModalOpen(false)}
            aria-label="Đóng chế độ Test Smart Cube"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Hardware Quick Controls */}
        <div className="flex flex-wrap gap-2">
          {connectionStatus !== 'connected' ? (
            <>
              <button
                type="button"
                onClick={() => void connectSmartCube(false)}
                className="min-h-11 px-4 rounded-xl bg-[var(--color-accent)] text-[var(--color-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Bluetooth className="h-4 w-4" />
                <span>Kết nối GAN i4</span>
              </button>
              <button
                type="button"
                onClick={() => void connectSmartCube(true)}
                className="min-h-11 px-3.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-ble)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FlaskConical className="h-4 w-4" />
                <span>Bật Mock Test</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void resetCubeState()}
                className="min-h-11 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Cube</span>
              </button>
              <button
                type="button"
                onClick={handleZeroGyro}
                className="min-h-11 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Compass className="h-3.5 w-3.5" />
                <span>Reset Gyro</span>
              </button>
              <button
                type="button"
                onClick={() => void setGyroEnabled(!settings.gyroEnabled)}
                className={`min-h-11 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  settings.gyroEnabled
                    ? 'border-[var(--color-optimal)]/40 bg-[var(--color-optimal)]/12 text-[var(--color-optimal)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted-foreground)]'
                }`}
              >
                <span>Gyro: {settings.gyroEnabled ? 'BẬT' : 'TẮT'}</span>
              </button>
              <button
                type="button"
                onClick={() => void disconnectSmartCube()}
                className="min-h-11 px-3 rounded-xl border border-[var(--color-destructive)]/40 bg-[var(--color-destructive)]/12 text-xs font-medium text-[#FCA5A5] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Power className="h-3.5 w-3.5" />
                <span>Ngắt</span>
              </button>
            </>
          )}
        </div>

        {/* Live 3D Cube + Diagnostic Summary */}
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-4 items-center">
          <div className="flex flex-col items-center">
            <Cube3D
              facelets={facelets}
              lastMove={lastCubeMove}
              size={165}
              topFace={settings.topFace}
              straightFront={gyroStraightFront}
              quaternion={mockQuatOverride}
              followLiveGyro={settings.gyroEnabled && mockQuatOverride === null}
            />
            <div className="mt-2 flex items-center gap-2 font-mono-tabular text-xs">
              <span className="rounded-md bg-[var(--color-background)] border border-[var(--color-border)] px-2.5 py-1 font-bold text-[var(--color-accent)]">
                {lastMove ?? '—'}
              </span>
              {lastCompound && (
                <span className="rounded-md bg-[var(--color-ble)]/15 border border-[var(--color-ble)]/40 px-2 py-1 font-semibold text-[var(--color-ble)]">
                  {lastCompound}
                </span>
              )}
              {lastGyroRot && (
                <span className="rounded-md bg-[var(--color-optimal)]/15 border border-[var(--color-optimal)]/40 px-2 py-1 font-semibold text-[var(--color-optimal)]">
                  Gyro: {lastGyroRot}
                </span>
              )}
            </div>
          </div>

          {/* Checklist + Live Gyro X/Y/Z Gauges */}
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 font-mono-tabular text-center">
              <div className="rounded-xl bg-[var(--color-background)] p-2 border border-[var(--color-border)]">
                <p className="text-[10px] text-[var(--color-muted-foreground)]">MẶT</p>
                <p className="text-sm font-bold text-[var(--color-optimal)]">{testedFaceCount}/6</p>
              </div>
              <div className="rounded-xl bg-[var(--color-background)] p-2 border border-[var(--color-border)]">
                <p className="text-[10px] text-[var(--color-muted-foreground)]">GYRO XYZ</p>
                <p className="text-sm font-bold text-[var(--color-ble)]">{testedGyroAxesCount}/3</p>
              </div>
              <div className="rounded-xl bg-[var(--color-background)] p-2 border border-[var(--color-border)]">
                <p className="text-[10px] text-[var(--color-muted-foreground)]">TPS</p>
                <p className="text-sm font-bold text-[var(--color-accent)]">{liveTps}</p>
              </div>
            </div>

            {/* Gyro X / Y / Z Gauges */}
            <div className="space-y-2">
              <GyroAxisBar label="Gyro X (Pitch · xoay x)" axisColor="#EB4747" deg={euler.x} />
              <GyroAxisBar label="Gyro Y (Yaw · xoay y)" axisColor="#1ABE57" deg={euler.y} />
              <GyroAxisBar label="Gyro Z (Roll · xoay z)" axisColor="#78ADDE" deg={euler.z} />
            </div>

            <p className="font-mono-tabular text-[10px] text-[var(--color-muted-foreground)]">
              Quaternion:{' '}
              {activeQuat
                ? `[${activeQuat.map((v) => v.toFixed(2)).join(', ')}]`
                : settings.gyroEnabled
                  ? 'Đang chờ tín hiệu Gyro...'
                  : 'Gyro đang TẮT'}
            </p>
          </div>
        </div>

        {/* Whole-Cube Gyro Rotations (x, x', y, y', z, z') */}
        <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Kiểm tra xoay cả khối (Gyro x / y / z)</span>
            <span className="font-mono-tabular text-[11px] text-[var(--color-muted-foreground)]">
              Nghiêng hoặc xoay ≥ 55°
            </span>
          </div>
          <div className="grid grid-cols-6 gap-1.5 font-mono-tabular text-xs">
            {GYRO_ROTATIONS.map((rot) => {
              const count = gyroHits[rot] ?? 0;
              return (
                <div
                  key={rot}
                  className={`min-h-10 rounded-xl border flex flex-col items-center justify-center ${
                    count > 0
                      ? 'border-[var(--color-optimal)] bg-[var(--color-optimal)]/15 text-[var(--color-optimal)] font-bold'
                      : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                  }`}
                >
                  <span>{rot}</span>
                  {count > 0 && <span className="text-[9px]">×{count}</span>}
                </div>
              );
            })}
          </div>
        </section>

        {/* 12 Face Turns Diagnostic Matrix (U..B') */}
        <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Kiểm tra 6 mặt (12 hướng xoay cơ bản)</span>
            <span className="font-mono-tabular text-[11px] text-[var(--color-muted-foreground)]">
              {Object.values(moveCounts).reduce((a, b) => a + b, 0)} lượt xoay
            </span>
          </div>
          <div className="grid grid-cols-6 gap-1.5 font-mono-tabular text-xs">
            {FACE_TURNS.map((m) => {
              const count = moveCounts[m] ?? 0;
              const isLatest = lastMove === m;
              return (
                <div
                  key={m}
                  className={`min-h-11 rounded-xl border flex flex-col items-center justify-center transition-colors ${
                    isLatest
                      ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/25 text-[var(--color-accent)] font-bold'
                      : count > 0
                        ? 'border-[var(--color-optimal)]/60 bg-[var(--color-optimal)]/10 text-[var(--color-foreground)] font-semibold'
                        : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                  }`}
                >
                  <span>{m}</span>
                  <span className="text-[9px] opacity-80">{count > 0 ? `×${count}` : '·'}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Wide Moves (r, l, u, d, f, b) & Slice Moves (M, E, S) */}
        <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold">
              Kiểm tra Wide (r, l, u, d, f, b nhỏ) &amp; Slice (M, E, S)
            </span>
            <span className="font-mono-tabular text-[11px] text-[var(--color-ble)]">
              {testedCompoundCount} tổ hợp đã nhận
            </span>
          </div>
          <p className="text-[11px] text-[var(--color-muted-foreground)]">
            Trên GAN i4: xoay <strong>Slice</strong> (<code>M = L&apos;+R</code>,{' '}
            <code>E = D&apos;+U</code>, <code>S = F&apos;+B</code> trong &lt;340ms) hoặc xoay{' '}
            <strong>Wide</strong> (<code>r = L+x</code>, <code>u = D+y</code>,{' '}
            <code>f = B+z</code> kết hợp Gyro) sẽ tự động sáng đèn bên dưới.
          </p>

          <div className="grid grid-cols-6 gap-1.5 font-mono-tabular text-xs">
            {WIDE_MOVES.map((w) => {
              const hit = (compoundHits[w] ?? 0) > 0;
              return (
                <div
                  key={w}
                  className={`min-h-9 rounded-lg border flex items-center justify-center gap-1 ${
                    hit
                      ? 'border-[var(--color-ble)] bg-[var(--color-ble)]/15 text-[var(--color-ble)] font-bold'
                      : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                  }`}
                >
                  <span>{w}</span>
                  {hit && <CheckCircle2 className="h-3 w-3" />}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-6 gap-1.5 font-mono-tabular text-xs">
            {SLICE_MOVES.map((s) => {
              const hit = (compoundHits[s] ?? 0) > 0;
              return (
                <div
                  key={s}
                  className={`min-h-9 rounded-lg border flex items-center justify-center gap-1 ${
                    hit
                      ? 'border-[var(--color-purple)]/50 bg-[var(--color-purple-soft)] text-[var(--color-purple-text)] font-bold'
                      : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                  }`}
                >
                  <span>{s}</span>
                  {hit && <CheckCircle2 className="h-3 w-3" />}
                </div>
              );
            })}
          </div>
        </section>

        {/* Mock Quick Test Triggers (when Mock connected or ?mockCube=1) */}
        {(isMockCube ||
          (typeof window !== 'undefined' &&
            new URLSearchParams(window.location.search).get('mockCube') === '1')) && (
          <div className="rounded-2xl border border-dashed border-[var(--color-ble)]/50 bg-[var(--color-ble)]/5 p-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono-tabular text-[var(--color-ble)]">Giả lập cảm biến:</span>
            <button
              type="button"
              onClick={() => void handleMockTestAction('faces')}
              className="min-h-11 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] cursor-pointer"
            >
              Thử 6 mặt
            </button>
            <button
              type="button"
              onClick={() => void handleMockTestAction('wideR')}
              className="min-h-11 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] cursor-pointer"
            >
              Thử r / M&apos;
            </button>
            <button
              type="button"
              onClick={() => void handleMockTestAction('wideU')}
              className="min-h-11 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] cursor-pointer"
            >
              Thử u / E&apos;
            </button>
            <button
              type="button"
              onClick={() => void handleMockTestAction('gyroXYZ')}
              className="min-h-11 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] cursor-pointer"
            >
              Thử Gyro X/Y/Z
            </button>
          </div>
        )}

        {/* Live Move Stream Log */}
        <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Nhật ký tín hiệu trực tiếp ({log.length})</span>
            <button
              type="button"
              onClick={handleClearStats}
              className="min-h-11 px-2.5 inline-flex items-center gap-1 rounded-lg text-xs text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Đặt lại kết quả</span>
            </button>
          </div>

          <div className="max-h-36 overflow-y-auto divide-y divide-[var(--color-border)]/50 font-mono-tabular text-xs">
            {log.length === 0 ? (
              <p className="py-4 text-center text-[var(--color-muted-foreground)]">
                Hãy xoay bất kỳ mặt nào trên GAN i4 để kiểm tra tín hiệu...
              </p>
            ) : (
              log.map((row) => (
                <div key={row.id} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--color-foreground)] min-w-8">
                    {row.move}
                  </span>
                  <span className="flex-1 text-[var(--color-ble)] truncate">
                    {row.compoundLabel ?? ''}
                  </span>
                  <span className="text-[var(--color-muted-foreground)]">
                    {row.deltaMs !== null ? `+${row.deltaMs}ms` : 'start'}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
