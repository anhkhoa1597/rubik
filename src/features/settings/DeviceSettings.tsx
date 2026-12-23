import { useCallback, useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Activity,
  BatteryMedium,
  Bluetooth,
  BluetoothConnected,
  Box,
  Compass,
  Copy,
  FlaskConical,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { normalizeMacAddress } from '../../modules/gan-ble';
import {
  listAllSolves,
  saveDeviceMac,
  type DeviceRecord,
} from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';

export function DeviceSettings() {
  const {
    db,
    settings,
    connectionStatus,
    deviceName,
    batteryLevel,
    connectSmartCube,
    disconnectSmartCube,
    resetCubeState,
    resetGyro,
    setSyncModalOpen,
    setTesterModalOpen,
    setCubeMode,
    setGyroEnabled,
    showToast,
  } = useAppStore(
    useShallow((s) => ({
      db: s.db,
      settings: s.settings,
      connectionStatus: s.connectionStatus,
      deviceName: s.deviceName,
      batteryLevel: s.batteryLevel,
      connectSmartCube: s.connectSmartCube,
      disconnectSmartCube: s.disconnectSmartCube,
      resetCubeState: s.resetCubeState,
      resetGyro: s.resetGyro,
      setSyncModalOpen: s.setSyncModalOpen,
      setTesterModalOpen: s.setTesterModalOpen,
      setCubeMode: s.setCubeMode,
      setGyroEnabled: s.setGyroEnabled,
      showToast: s.showToast,
    })),
  );

  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [solveCountsByDevice, setSolveCountsByDevice] = useState<Map<string, number>>(new Map());
  const [adding, setAdding] = useState(false);
  const [nameInput, setNameInput] = useState('GANi4');
  const [macInput, setMacInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [list, allSolves] = await Promise.all([
      db.devices.orderBy('lastConnectedAt').reverse().toArray(),
      listAllSolves(db),
    ]);
    const counts = new Map<string, number>();
    for (const s of allSolves) {
      if (!s.isSmartCube) continue;
      const key = s.deviceName ?? 'GAN i4';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    setDevices(list);
    setSolveCountsByDevice(counts);
  }, [db]);

  useEffect(() => {
    void reload();
  }, [reload, connectionStatus]);

  const handleSaveManualMac = async (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeMacAddress(macInput);
    if (!norm) {
      setError('MAC không hợp lệ (cần 12 ký tự hex, ví dụ 54:6C:50:B0:14:C9).');
      return;
    }
    await saveDeviceMac(db, nameInput.trim() || 'GANi4', norm);
    setMacInput('');
    setError(null);
    setAdding(false);
    await reload();
    showToast(`Đã lưu MAC ${norm}`, 'optimal');
  };

  const handleDeleteDevice = async (id: string) => {
    await db.devices.delete(id);
    await reload();
    showToast('Đã xóa thiết bị đã lưu', 'info');
  };

  const handleCopyMac = (mac: string) => {
    void navigator.clipboard?.writeText(mac).catch(() => {});
    showToast(`Đã copy MAC ${mac}`, 'info');
  };

  return (
    <div className="space-y-4">
      {/* Live Connection Card */}
      <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Kết nối Smart Cube (GAN i4)</h2>
            <p className="text-xs text-[var(--color-muted-foreground)]">
              Hỗ trợ Web Bluetooth trên Android Chrome, Desktop Chrome/Edge và iOS Bluefy.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {connectionStatus === 'connected' ? (
              <>
                <button
                  type="button"
                  onClick={() => setSyncModalOpen(true)}
                  className="min-h-11 px-3 rounded-xl border border-[var(--color-accent)]/40 bg-[var(--color-accent)]/12 text-xs font-medium text-[var(--color-accent)] cursor-pointer"
                >
                  Sync Cube
                </button>
                <button
                  type="button"
                  onClick={() => resetGyro()}
                  className="min-h-11 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Gyro</span>
                </button>
                <button
                  type="button"
                  onClick={() => void resetCubeState()}
                  className="min-h-11 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] text-xs cursor-pointer"
                >
                  Reset Cube
                </button>
                <button
                  type="button"
                  onClick={() => void setGyroEnabled(!settings.gyroEnabled)}
                  className={`min-h-11 px-3 rounded-xl border text-xs inline-flex items-center gap-1.5 cursor-pointer ${
                    settings.gyroEnabled
                      ? 'border-[var(--color-optimal)]/40 bg-[var(--color-optimal)]/10 text-[var(--color-optimal)]'
                      : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                  }`}
                >
                  <Compass className="h-3.5 w-3.5" />
                  <span>Gyro: {settings.gyroEnabled ? 'BẬT' : 'TẮT'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTesterModalOpen(true)}
                  className="min-h-11 px-3 rounded-xl border border-[var(--color-ble)]/40 bg-[var(--color-ble)]/10 text-xs font-medium text-[var(--color-ble)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Activity className="h-3.5 w-3.5" />
                  <span>Test Smart Cube</span>
                </button>
                <button
                  type="button"
                  onClick={() => void disconnectSmartCube()}
                  className="min-h-11 px-3 rounded-xl border border-[var(--color-destructive)]/40 bg-[var(--color-destructive)]/10 text-xs text-[#FCA5A5] cursor-pointer"
                >
                  Ngắt kết nối
                </button>
              </>
            ) : (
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
                  onClick={() => setTesterModalOpen(true)}
                  className="min-h-11 px-3.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] text-xs text-[var(--color-accent)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Activity className="h-3.5 w-3.5" />
                  <span>Test Smart Cube</span>
                </button>
                <button
                  type="button"
                  onClick={() => void connectSmartCube(true)}
                  className="min-h-11 px-3.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] text-xs text-[var(--color-ble)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  <span>Thử chế độ Mock</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Cube Mode Switcher (Smart GAN i4 vs Regular Cube) */}
        <div className="pt-2 border-t border-[var(--color-border)]/70 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold">Loại Rubik sử dụng</p>
            <p className="text-[11px] text-[var(--color-muted-foreground)]">
              Chuyển sang Rubik thường để bấm giờ tối giản không nhận diện Smart Cube.
            </p>
          </div>
          <div className="grid grid-cols-2 rounded-xl bg-[var(--color-background)] p-1 border border-[var(--color-border)]">
            <button
              type="button"
              onClick={() => void setCubeMode('smart')}
              className={`min-h-11 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                settings.cubeMode === 'smart'
                  ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)]'
                  : 'text-[var(--color-muted-foreground)]'
              }`}
            >
              Smart Cube (GAN i4)
            </button>
            <button
              type="button"
              onClick={() => void setCubeMode('regular')}
              className={`min-h-11 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                settings.cubeMode === 'regular'
                  ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)]'
                  : 'text-[var(--color-muted-foreground)]'
              }`}
            >
              Rubik thường
            </button>
          </div>
        </div>

        {connectionStatus === 'connected' && (
          <div className="rounded-xl border border-[var(--color-optimal)]/30 bg-[var(--color-optimal)]/10 px-3.5 py-2.5 flex items-center justify-between text-xs text-[var(--color-optimal)]">
            <span className="inline-flex items-center gap-2 font-medium">
              <BluetoothConnected className="h-4 w-4" />
              <span>Đang kết nối: {deviceName ?? 'GAN i4'}</span>
            </span>
            {batteryLevel !== null && (
              <span className="font-mono-tabular inline-flex items-center gap-1">
                <BatteryMedium className="h-4 w-4" />
                {batteryLevel}%
              </span>
            )}
          </div>
        )}
      </section>

      {/* Saved / Connected Devices Cards (Img 46 Style!) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Thiết bị đã lưu ({devices.length})</h3>
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="min-h-11 px-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 text-[var(--color-accent)]" />
            <span>Thêm MAC thủ công</span>
          </button>
        </div>

        {adding && (
          <form
            onSubmit={(e) => void handleSaveManualMac(e)}
            className="rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Tên thiết bị (VD: GANi4_14C9)"
                className="min-h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-xs"
              />
              <input
                type="text"
                value={macInput}
                onChange={(e) => {
                  setMacInput(e.target.value);
                  setError(null);
                }}
                placeholder="54:6C:50:B0:14:C9"
                className="min-h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3 font-mono-tabular text-xs uppercase"
              />
            </div>
            {error && <p className="text-xs text-[var(--color-destructive)]">{error}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="min-h-11 px-3 text-xs text-[var(--color-muted-foreground)] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="min-h-11 px-4 rounded-xl bg-[var(--color-accent)] text-[var(--color-on-accent)] text-xs font-semibold cursor-pointer"
              >
                Lưu MAC
              </button>
            </div>
          </form>
        )}

        {devices.length === 0 ? (
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center text-xs text-[var(--color-muted-foreground)]">
            Chưa có GAN i4 nào được lưu. Khi kết nối lần đầu, địa chỉ MAC sẽ tự động lưu lại tại đây.
          </div>
        ) : (
          <div className="space-y-3">
            {devices.map((d) => {
              const solveCount = solveCountsByDevice.get(d.name) ?? 0;
              return (
                <div
                  key={d.id}
                  className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="h-11 w-11 rounded-xl bg-[var(--color-surface-elevated)] flex items-center justify-center shrink-0 text-[var(--color-foreground)]">
                      <Box className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold truncate">{d.name}</p>
                        <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-0.5 font-mono-tabular text-[10px] text-[var(--color-accent)]">
                          3x3x3
                        </span>
                      </div>
                      <p className="mt-1 inline-block rounded-md bg-[var(--color-background)] px-2 py-0.5 text-[11px] text-[var(--color-muted-foreground)]">
                        Đã dùng trong {solveCount} lượt giải
                      </p>
                    </div>
                  </div>

                  {/* MAC Row with Copy Button (Img 46) */}
                  <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] pl-3 pr-1 py-1 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 font-mono-tabular text-xs">
                      <span className="text-[var(--color-muted-foreground)]">MAC</span>
                      <span className="truncate text-[var(--color-foreground)]">
                        {d.macAddress}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyMac(d.macAddress)}
                      aria-label={`Copy MAC ${d.macAddress}`}
                      className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleDeleteDevice(d.id)}
                    aria-label={`Xóa thiết bị ${d.name}`}
                    className="w-full min-h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] hover:bg-[var(--color-destructive)]/12 hover:text-[#FCA5A5] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Xóa thiết bị</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
