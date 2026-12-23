import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bluetooth,
  Box,
  ChevronDown,
  Compass,
  Loader2,
  Power,
  RotateCcw,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../stores/useAppStore';

export function CubeConnectionPill() {
  const {
    cubeMode,
    gyroEnabled,
    connectionStatus,
    unexpectedDisconnect,
    lastConnectedDeviceName,
    deviceName,
    batteryLevel,
    connectSmartCube,
    reconnectSmartCube,
    dismissUnexpectedDisconnect,
    disconnectSmartCube,
    resetGyro,
    resetCubeState,
    setSyncModalOpen,
    setTesterModalOpen,
    setCubeMode,
    setGyroEnabled,
  } = useAppStore(
    useShallow((s) => ({
      cubeMode: s.settings.cubeMode,
      gyroEnabled: s.settings.gyroEnabled,
      connectionStatus: s.connectionStatus,
      unexpectedDisconnect: s.unexpectedDisconnect,
      lastConnectedDeviceName: s.lastConnectedDeviceName,
      deviceName: s.deviceName,
      batteryLevel: s.batteryLevel,
      connectSmartCube: s.connectSmartCube,
      reconnectSmartCube: s.reconnectSmartCube,
      dismissUnexpectedDisconnect: s.dismissUnexpectedDisconnect,
      disconnectSmartCube: s.disconnectSmartCube,
      resetGyro: s.resetGyro,
      resetCubeState: s.resetCubeState,
      setSyncModalOpen: s.setSyncModalOpen,
      setTesterModalOpen: s.setTesterModalOpen,
      setCubeMode: s.setCubeMode,
      setGyroEnabled: s.setGyroEnabled,
    })),
  );

  const [menuOpen, setMenuOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  // 1. Regular (Non-Smart) Cube Mode Pill
  if (cubeMode === 'regular') {
    return (
      <div ref={wrapRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-label="Chế độ Rubik thường — bấm để chuyển đổi"
          className="min-h-11 px-3.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] text-xs sm:text-sm font-medium text-[var(--color-foreground-secondary)] inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <Box className="h-4 w-4 text-[var(--color-accent)]" />
          <span>Rubik thường</span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-[var(--color-muted-foreground)] transition-transform ${
              menuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {menuOpen && (
          <div className="absolute right-0 mt-2 w-60 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 shadow-[var(--shadow-panel)] z-50">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void setCubeMode('smart');
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <Bluetooth className="h-4 w-4 text-[var(--color-ble)]" />
              <span>Chuyển sang Smart Cube (GAN i4)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void connectSmartCube(false);
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <Bluetooth className="h-4 w-4 text-[var(--color-optimal)]" />
              <span>Kết nối GAN i4 ngay</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setTesterModalOpen(true);
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <Activity className="h-4 w-4 text-[var(--color-accent)]" />
              <span>Test Smart Cube (Gyro &amp; Turn)</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  // 2. Connecting State
  if (connectionStatus === 'connecting') {
    return (
      <div className="min-h-11 px-3 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] inline-flex items-center gap-2 text-xs font-medium text-[var(--color-muted-foreground)]">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--color-ble)]" />
        <span>Đang kết nối...</span>
        <button
          type="button"
          onClick={() => void disconnectSmartCube()}
          aria-label="Hủy kết nối"
          className="h-7 w-7 inline-flex items-center justify-center rounded-full hover:bg-[var(--color-surface-elevated)] text-[var(--color-foreground)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  // 3. Connected Smart Cube Dropdown (Reset Cube [D8], Reset Gyro [U8], Gyro Toggle, Cube State, Test, Regular Mode, Disconnect)
  if (connectionStatus === 'connected') {
    return (
      <div ref={wrapRef} className="relative flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-label="Trạng thái kết nối GAN i4"
          className="min-h-11 px-3.5 rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] text-xs sm:text-sm font-medium text-[var(--color-foreground-secondary)] inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-optimal)] shrink-0" />
          <span className="font-mono-tabular text-[var(--color-foreground)]">
            {batteryLevel !== null ? `${batteryLevel}%` : deviceName ?? 'GAN i4'}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-[var(--color-muted-foreground)] transition-transform ${
              menuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-full mt-2 w-64 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 shadow-[var(--shadow-panel)] z-50">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void resetCubeState();
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center justify-between gap-2 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2.5">
                <RotateCcw className="h-4 w-4 text-[var(--color-muted-foreground)]" />
                <span>Reset Cube</span>
              </span>
              <span className="font-mono-tabular text-[11px] text-[var(--color-muted-foreground)]">
                [D8]
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                resetGyro();
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center justify-between gap-2 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2.5">
                <Compass className="h-4 w-4 text-[var(--color-muted-foreground)]" />
                <span>Reset Gyro</span>
              </span>
              <span className="font-mono-tabular text-[11px] text-[var(--color-muted-foreground)]">
                [U8]
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                void setGyroEnabled(!gyroEnabled);
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center justify-between gap-2 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2.5">
                <Compass
                  className={`h-4 w-4 ${
                    gyroEnabled
                      ? 'text-[var(--color-optimal)]'
                      : 'text-[var(--color-muted-foreground)]'
                  }`}
                />
                <span>Gyro trên Rubik</span>
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono-tabular text-[10px] font-semibold ${
                  gyroEnabled
                    ? 'bg-[var(--color-optimal)]/15 text-[var(--color-optimal)]'
                    : 'bg-[var(--color-muted)] text-[var(--color-muted-foreground)]'
                }`}
              >
                {gyroEnabled ? 'BẬT' : 'TẮT'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setSyncModalOpen(true);
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <Box className="h-4 w-4 text-[var(--color-muted-foreground)]" />
              <span>Cube State (Đồng bộ)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setTesterModalOpen(true);
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <Activity className="h-4 w-4 text-[var(--color-accent)]" />
              <span>Test Smart Cube</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void setCubeMode('regular');
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <Box className="h-4 w-4 text-[var(--color-muted-foreground)]" />
              <span>Chuyển Rubik thường</span>
            </button>

            <div className="my-1 border-t border-[var(--color-border)]/80" />

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void disconnectSmartCube();
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs font-medium flex items-center gap-2.5 text-[var(--color-destructive-text)] hover:bg-[var(--color-destructive)]/12 cursor-pointer"
            >
              <Power className="h-4 w-4" />
              <span>Disconnect</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  // 4. Unexpectedly Disconnected / Sleeping GAN i4: Prominent 1-Tap Reconnect Split Pill
  if (unexpectedDisconnect) {
    const label = lastConnectedDeviceName ?? 'GAN i4';
    return (
      <div ref={wrapRef} className="relative">
        <div className="inline-flex items-center rounded-full border border-[var(--color-accent)]/55 bg-[var(--color-accent-soft)] overflow-hidden transition-colors shadow-[0_2px_12px_rgba(250,140,56,0.16)]">
          <button
            type="button"
            data-testid="ble-reconnect-btn"
            onClick={() => void reconnectSmartCube()}
            title={`Kết nối lại ${label}`}
            className="min-h-11 pl-3.5 pr-2.5 hover:bg-[var(--color-accent)]/15 text-xs sm:text-sm font-semibold text-[var(--color-accent)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span>Kết nối lại</span>
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-label="Tùy chọn kết nối lại Rubik"
            className="min-h-11 min-w-10 border-l border-[var(--color-accent)]/30 hover:bg-[var(--color-accent)]/15 inline-flex items-center justify-center text-[var(--color-accent)] cursor-pointer"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        {menuOpen && (
          <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 shadow-[var(--shadow-panel)] z-50">
            <p className="px-3 py-1.5 text-[11px] text-[var(--color-muted-foreground)]">
              {label} vừa ngắt kết nối hoặc tự ngủ.
            </p>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void reconnectSmartCube();
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs font-semibold text-[var(--color-accent)] flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Kết nối lại {label}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                void setCubeMode('regular');
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <Box className="h-4 w-4 text-[var(--color-muted-foreground)]" />
              <span>Chuyển sang Rubik thường</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setTesterModalOpen(true);
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <Activity className="h-4 w-4 text-[var(--color-ble)]" />
              <span>Test Smart Cube (Gyro &amp; Turn)</span>
            </button>
            <div className="my-1 border-t border-[var(--color-border)]/80" />
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                dismissUnexpectedDisconnect();
              }}
              className="w-full min-h-11 px-3 rounded-xl text-left text-xs text-[var(--color-muted-foreground)] flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              <X className="h-4 w-4" />
              <span>Ẩn thông báo này</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  // 5. Disconnected Smart Mode: Split Pill ([Bluetooth Connect] | [v] quick menu to switch Regular Mode or open Tester!)
  return (
    <div ref={wrapRef} className="relative">
      <div className="inline-flex items-center rounded-full border border-[var(--color-border)] bg-transparent hover:bg-[var(--color-surface)]/50 overflow-hidden transition-colors">
        <button
          type="button"
          onClick={() => void connectSmartCube(false)}
          className="min-h-11 pl-3.5 pr-2.5 hover:bg-[var(--color-surface)] text-xs sm:text-sm font-medium text-[var(--color-foreground-secondary)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <Bluetooth className="h-4 w-4 text-[var(--color-ble)]" />
          <span>Connect</span>
        </button>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-label="Tùy chọn chế độ Rubik"
          className="min-h-11 min-w-11 border-l border-[var(--color-border)] hover:bg-[var(--color-surface-elevated)] inline-flex items-center justify-center text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer"
        >
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {menuOpen && (
        <div className="absolute right-0 mt-2 w-60 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1.5 shadow-[var(--shadow-panel)] z-50">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              void setCubeMode('regular');
            }}
            className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
          >
            <Box className="h-4 w-4 text-[var(--color-accent)]" />
            <span>Chuyển sang Rubik thường</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setTesterModalOpen(true);
            }}
            className="w-full min-h-11 px-3 rounded-xl text-left text-xs flex items-center gap-2.5 hover:bg-[var(--color-surface-elevated)] cursor-pointer"
          >
            <Activity className="h-4 w-4 text-[var(--color-ble)]" />
            <span>Test Smart Cube (Gyro &amp; Turn)</span>
          </button>
        </div>
      )}
    </div>
  );
}
