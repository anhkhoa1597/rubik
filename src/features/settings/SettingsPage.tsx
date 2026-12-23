import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Gamepad2,
  SlidersHorizontal,
  Smartphone,
} from 'lucide-react';
import { type FaceChar } from '../../modules/cube-engine';
import { type CrossColorMode } from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';
import { BackupRestorePanel } from './BackupRestorePanel';
import { DeviceSettings } from './DeviceSettings';
import { GestureRemapper } from './GestureRemapper';

export type SettingsSection = 'hub' | 'devices' | 'preferences' | 'gestures' | 'backup';

interface SettingsPageProps {
  initialSection?: SettingsSection;
}

function PrefCheckboxRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="min-h-11 flex items-start gap-3 py-1.5 cursor-pointer select-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 rounded accent-[#2A80CB] shrink-0 cursor-pointer"
      />
      <span className="space-y-0.5">
        <span className="block text-sm font-medium text-[var(--color-foreground)]">{title}</span>
        <span className="block text-xs leading-relaxed text-[var(--color-muted-foreground)]">
          {description}
        </span>
      </span>
    </label>
  );
}

export function SettingsPage({ initialSection }: SettingsPageProps = {}) {
  const settings = useAppStore((s) => s.settings);
  const saveSettingsPatch = useAppStore((s) => s.saveSettingsPatch);
  const setGyroEnabled = useAppStore((s) => s.setGyroEnabled);
  const setCubeMode = useAppStore((s) => s.setCubeMode);
  const connectionStatus = useAppStore((s) => s.connectionStatus);
  const deviceName = useAppStore((s) => s.deviceName);
  const registerBackHandler = useAppStore((s) => s.registerBackHandler);
  const storeSection = useAppStore((s) => s.settingsSection);
  const setStoreSection = useAppStore((s) => s.setSettingsSection);

  const [propHydrated, setPropHydrated] = useState(initialSection === undefined);
  const section: SettingsSection =
    !propHydrated && initialSection !== undefined ? initialSection : storeSection;
  const setSection = (next: SettingsSection) => {
    setPropHydrated(true);
    setStoreSection(next);
  };
  const sectionRef = useRef<SettingsSection>(section);
  sectionRef.current = section;

  useEffect(() => {
    if (initialSection !== undefined) {
      setStoreSection(initialSection, { replaceUrl: true });
      setPropHydrated(true);
    }
  }, [initialSection, setStoreSection]);

  // Fixed [L4] back handler: return from any Settings subview back to Settings Hub
  useEffect(() => {
    return registerBackHandler(() => {
      if (sectionRef.current !== 'hub') {
        sectionRef.current = 'hub';
        setStoreSection('hub');
        return true;
      }
      return false;
    });
  }, [registerBackHandler, setStoreSection]);

  if (section !== 'hub') {
    const titles: Record<Exclude<SettingsSection, 'hub'>, string> = {
      devices: 'Thiết bị GAN i4',
      preferences: 'Tùy chỉnh (Preferences)',
      gestures: 'Điều khiển 6 cử chỉ & U8',
      backup: 'Sao lưu & Chuyển dữ liệu',
    };

    return (
      <div className="w-full max-w-5xl mx-auto px-3 sm:px-8 py-4 flex flex-col gap-4">
        {/* Back Header (< Settings | Subview Title) */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSection('hub')}
            className="min-h-11 px-2 -ml-2 inline-flex items-center gap-1 text-sm font-medium text-[var(--color-ble)] cursor-pointer rounded-lg hover:bg-[var(--color-surface)]"
          >
            <ChevronLeft className="h-5 w-5" />
            <span>Cài đặt</span>
          </button>
          <h1 className="text-base font-semibold">{titles[section]}</h1>
          <span className="w-16" />
        </div>

        {section === 'devices' && <DeviceSettings />}
        {section === 'gestures' && <GestureRemapper />}
        {section === 'backup' && <BackupRestorePanel />}

        {section === 'preferences' && (
          <div className="space-y-4">
            {/* Visual Settings (Img 45 & 44) */}
            <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
              <h2 className="text-base font-semibold">Hiển thị &amp; Khối 3D (Visual)</h2>

              <div className="space-y-1.5">
                <label htmlFor="top-face-select" className="block text-sm font-medium">
                  Mặt trên khối 3D Playground
                </label>
                <select
                  id="top-face-select"
                  value={settings.topFace}
                  onChange={(e) =>
                    void saveSettingsPatch({ topFace: e.target.value as FaceChar })
                  }
                  className="w-full min-h-11 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-background)] px-4 text-xs"
                >
                  <option value="D">Vàng trên (Trắng dưới — chuẩn giải CFOP)</option>
                  <option value="U">Trắng trên (chuẩn WCA scramble)</option>
                </select>
              </div>

              <PrefCheckboxRow
                title="Bật cảm biến Gyro trên Smart Rubik"
                description="Tắt để ngừng đọc cảm biến góc xoay từ GAN i4 (khóa góc nhìn 3D cố định & tiết kiệm pin)."
                checked={settings.gyroEnabled}
                onChange={(v) => void setGyroEnabled(v)}
              />
              <PrefCheckboxRow
                title="Gắn nhãn chất lượng kiểu cờ vua (Optimal / Brilliant / Blunder)"
                description="Hiển thị badge đánh giá trực tiếp trên từng giai đoạn trong Reconstruction."
                checked={settings.showChessQualityTags}
                onChange={(v) => void saveSettingsPatch({ showChessQualityTags: v })}
              />
              <PrefCheckboxRow
                title="Hiển thị góc xoay Gyro trong Playground"
                description="Xoay khối 3D theo cảm biến con quay hồi chuyển trên GAN i4."
                checked={settings.showGyroInPlayground}
                onChange={(v) => void saveSettingsPatch({ showGyroInPlayground: v })}
              />
              <PrefCheckboxRow
                title="Hiển thị góc xoay Gyro trong Training"
                description="Giữ nguyên hướng cầm GAN i4 thực tế khi tập công thức."
                checked={settings.showGyroInTraining}
                onChange={(v) => void saveSettingsPatch({ showGyroInTraining: v })}
              />
              <PrefCheckboxRow
                title="Hiệu ứng trôi nhẹ khi khối ở trạng thái chờ (Hover Animation)"
                description="Tạo chuyển động nổi tinh tế khi khối 3D đang rảnh."
                checked={settings.hoverAnimation}
                onChange={(v) => void saveSettingsPatch({ hoverAnimation: v })}
              />
              <PrefCheckboxRow
                title="Hiệu ứng hoàn tất (Success Animation)"
                description="Hiệu ứng phản hồi khi giải xong khối hoặc hoàn thành rep."
                checked={settings.successAnimation}
                onChange={(v) => void saveSettingsPatch({ successAnimation: v })}
              />
            </section>

            {/* Scramble & Hand Scramble (Img 42 & 43) */}
            <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
              <h2 className="text-base font-semibold">Scramble &amp; Xáo tay</h2>

              <PrefCheckboxRow
                title="Hiện sơ đồ trải phẳng 2D của Scramble (Rubik thường)"
                description="Hiển thị sơ đồ 6 mặt 2D chuẩn WCA khi dùng chế độ Rubik thường."
                checked={settings.showScramblePreview}
                onChange={(v) => void saveSettingsPatch({ showScramblePreview: v })}
              />
              <PrefCheckboxRow
                title="Ký hiệu chuẩn WCA (Rw thay vì r)"
                description="Hiển thị bước xoay 2 lớp dạng Rw, Uw, Fw trong scramble, công thức và reconstruction."
                checked={settings.wcaNotation}
                onChange={(v) => void saveSettingsPatch({ wcaNotation: v })}
              />

              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between text-sm">
                  <label htmlFor="scramble-size-slider" className="font-medium">
                    Cỡ chữ Scramble
                  </label>
                  <span className="font-mono-tabular text-[var(--color-ble)]">
                    {settings.scrambleTextScale}%
                  </span>
                </div>
                <input
                  id="scramble-size-slider"
                  type="range"
                  min={80}
                  max={140}
                  step={5}
                  value={settings.scrambleTextScale}
                  onChange={(e) =>
                    void saveSettingsPatch({ scrambleTextScale: Number(e.target.value) })
                  }
                  className="w-full accent-[#2A80CB]"
                />
              </div>

              <PrefCheckboxRow
                title='Hiện nút "Done Scrambling" (Hand Scramble)'
                description="Hiển thị nút xác nhận đã xáo xong khi dùng session Hand Scramble."
                checked={settings.handScrambleDoneButton}
                onChange={(v) => void saveSettingsPatch({ handScrambleDoneButton: v })}
              />
              <PrefCheckboxRow
                title="Bật xoay F8 để kết thúc xáo tay"
                description="Xoay mặt F 8 lần liên tiếp để chuyển thẳng sang sẵn sàng giải."
                checked={settings.handScrambleF4Finish}
                onChange={(v) => void saveSettingsPatch({ handScrambleF4Finish: v })}
              />
            </section>

            {/* Timer & Sound (Img 42 & 43) */}
            <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
              <h2 className="text-base font-semibold">Đồng hồ &amp; Âm thanh</h2>

              <PrefCheckboxRow
                title="Ẩn đồng hồ khi đang giải (Hide timer while solving)"
                description="Không nhảy số thời gian lúc đang xoay để tập trung tối đa — chỉ hiện kết quả sau khi hoàn tất."
                checked={settings.hideTimerWhileSolving}
                onChange={(v) => void saveSettingsPatch({ hideTimerWhileSolving: v })}
              />
              <PrefCheckboxRow
                title="Chế độ Rubik thường (không dùng Smart Cube)"
                description="Ẩn kết nối & nhận diện nước xoay, chỉ bấm giờ bằng Space hoặc chạm màn hình."
                checked={settings.cubeMode === 'regular'}
                onChange={(v) => void setCubeMode(v ? 'regular' : 'smart')}
              />
              <PrefCheckboxRow
                title="Tự động phạt +2 nếu xoay lố (Overturns < 500ms)"
                description="Tự cộng +2 nếu GAN i4 ghi nhận thêm bước xoay trong vòng 500ms ngay sau khi giải xong."
                checked={settings.autoPenalizeOverturns}
                onChange={(v) => void saveSettingsPatch({ autoPenalizeOverturns: v })}
              />
              <PrefCheckboxRow
                title="Bật Inspection 15s (mặc định)"
                description="Quan sát toàn màn hình đếm tiến 1..15s (cảnh báo 8s/12s, +2 sau 15s, DNF sau 17s)."
                checked={settings.inspectionEnabled}
                onChange={(v) => void saveSettingsPatch({ inspectionEnabled: v })}
              />

              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between text-sm">
                  <label htmlFor="timer-hold-slider" className="font-medium">
                    Thời gian giữ Space / Chạm để sẵn sàng
                  </label>
                  <span className="font-mono-tabular text-[var(--color-accent)]">
                    {settings.timerHoldMs} ms
                  </span>
                </div>
                <input
                  id="timer-hold-slider"
                  type="range"
                  min={0}
                  max={1000}
                  step={50}
                  value={settings.timerHoldMs}
                  onChange={(e) =>
                    void saveSettingsPatch({ timerHoldMs: Number(e.target.value) })
                  }
                  className="w-full accent-[var(--color-accent)]"
                />
              </div>

              <div className="pt-2 border-t border-[var(--color-border)]/70 space-y-2">
                <PrefCheckboxRow
                  title="Bật âm thanh hệ thống (Web Audio)"
                  description="Công tắc tổng cho các tín hiệu âm thanh."
                  checked={settings.soundEnabled}
                  onChange={(v) => void saveSettingsPatch({ soundEnabled: v })}
                />
                <PrefCheckboxRow
                  title="Âm thanh cảnh báo Inspection (8s & 12s)"
                  description="Phát tiếng bíp cảnh báo tại giây thứ 8 và 12."
                  checked={settings.inspectionSounds}
                  onChange={(v) => void saveSettingsPatch({ inspectionSounds: v })}
                />
                <PrefCheckboxRow
                  title="Âm thanh hoàn thành lượt giải (Solve Sounds)"
                  description="Phát âm báo nhẹ khi hoàn tất giải trên Playground."
                  checked={settings.solveSounds}
                  onChange={(v) => void saveSettingsPatch({ solveSounds: v })}
                />
                <PrefCheckboxRow
                  title="Âm thanh sẵn sàng (Ready Sound)"
                  description="Phát âm báo ngay khi hoàn thành xáo khối."
                  checked={settings.readySounds}
                  onChange={(v) => void saveSettingsPatch({ readySounds: v })}
                />
              </div>
            </section>

            {/* CFOP Habit-Breaker Thresholds & Post-Solve Suggestions */}
            <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
              <h2 className="text-base font-semibold">Phân tích CFOP &amp; Gợi ý ôn tập</h2>

              <PrefCheckboxRow
                title="Hiện thẻ gợi ý ôn tập khi quên công thức hoặc xoay chậm"
                description="Tự hiện thẻ gợi ý kèm sơ đồ case và nút [R4] / [L4] ngay dưới Playground khi hệ thống phát hiện xoay lạc alg đã lưu hoặc khựng lâu."
                checked={settings.showRefreshSuggestions}
                onChange={(v) => void saveSettingsPatch({ showRefreshSuggestions: v })}
              />
              <PrefCheckboxRow
                title="Hiện gợi ý học công thức tối ưu mới"
                description="Đề xuất học nhanh công thức tối ưu khi phát hiện giai đoạn F2L/OLL/PLL tốn nhiều bước hơn mức chuẩn."
                checked={settings.showLearnSuggestions}
                onChange={(v) => void saveSettingsPatch({ showLearnSuggestions: v })}
              />

              <div className="space-y-1.5">
                <label htmlFor="cross-color-select" className="block text-sm font-medium">
                  Màu Cross phân tích CFOP
                </label>
                <select
                  id="cross-color-select"
                  value={settings.crossColorMode}
                  onChange={(e) =>
                    void saveSettingsPatch({ crossColorMode: e.target.value as CrossColorMode })
                  }
                  className="w-full min-h-11 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-background)] px-4 text-xs"
                >
                  <option value="white">Trắng (White Cross)</option>
                  <option value="dual">Trắng / Vàng (Dual Neutral)</option>
                  <option value="neutral">Tất cả 6 mặt (Color Neutral)</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <label htmlFor="habit-stm-slider">Lệch tối đa STM</label>
                    <span className="font-mono-tabular text-[var(--color-accent)]">
                      +{settings.habitStmThreshold}
                    </span>
                  </div>
                  <input
                    id="habit-stm-slider"
                    type="range"
                    min={0}
                    max={4}
                    step={1}
                    value={settings.habitStmThreshold}
                    onChange={(e) =>
                      void saveSettingsPatch({ habitStmThreshold: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--color-accent)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <label htmlFor="habit-time-slider">Chậm hơn tối đa</label>
                    <span className="font-mono-tabular text-[var(--color-accent)]">
                      +{settings.habitTimePctThreshold}%
                    </span>
                  </div>
                  <input
                    id="habit-time-slider"
                    type="range"
                    min={5}
                    max={40}
                    step={5}
                    value={settings.habitTimePctThreshold}
                    onChange={(e) =>
                      void saveSettingsPatch({ habitTimePctThreshold: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--color-accent)]"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <label htmlFor="target-tps-slider">TPS mục tiêu</label>
                    <span className="font-mono-tabular text-[var(--color-accent)]">
                      {settings.targetTps.toFixed(1)}
                    </span>
                  </div>
                  <input
                    id="target-tps-slider"
                    type="range"
                    min={2.5}
                    max={9}
                    step={0.5}
                    value={settings.targetTps}
                    onChange={(e) =>
                      void saveSettingsPatch({ targetTps: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--color-accent)]"
                  />
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    );
  }

  // === SETTINGS HUB CARD MENU (Img 41 & 47 Style — Local-First, Minimalist) ===
  const menuCards: {
    id: Exclude<SettingsSection, 'hub'>;
    title: string;
    subtitle: string;
    icon: typeof Smartphone;
  }[] = [
    {
      id: 'devices',
      title: 'Thiết bị GAN i4 (Devices)',
      subtitle:
        connectionStatus === 'connected'
          ? `Đang kết nối: ${deviceName ?? 'GAN i4'} · quản lý MAC & cảm biến`
          : 'Kết nối Smart Cube, chế độ Mock & quản lý địa chỉ MAC',
      icon: Smartphone,
    },
    {
      id: 'preferences',
      title: 'Tùy chỉnh (Preferences)',
      subtitle: 'Hiển thị 3D, WCA Rw, cỡ chữ scramble, phạt +2, âm thanh & Habit-Breaker',
      icon: SlidersHorizontal,
    },
    {
      id: 'gestures',
      title: 'Điều khiển 6 cử chỉ & U8',
      subtitle: 'Gán chức năng xoay 8× (L8 cố định Quay lại / Đóng) cho từng màn hình & tùy chọn U8',
      icon: Gamepad2,
    },
    {
      id: 'backup',
      title: 'Sao lưu & Chuyển máy (Export Data)',
      subtitle: 'Xuất/nhập file .JSON hoặc copy mã nén CFOP1Z đồng bộ Điện thoại ↔ Laptop',
      icon: Download,
    },
  ];

  return (
    <div className="w-full max-w-5xl mx-auto px-3 sm:px-8 py-5 flex flex-col gap-4">
      <div className="px-1">
        <p className="font-mono-tabular text-xs uppercase tracking-widest text-[var(--color-accent)]">
          Cấu hình cá nhân · 100% Offline
        </p>
        <h1 className="mt-1 text-xl font-semibold">Cài đặt</h1>
      </div>

      <div className="space-y-3">
        {menuCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setSection(card.id)}
              className="w-full min-h-[76px] rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] p-4 flex items-center gap-4 text-left transition-colors cursor-pointer"
            >
              <span className="h-12 w-12 rounded-xl border border-[var(--color-blue-edge)] bg-[var(--color-blue-soft)] text-[var(--color-ble)] inline-flex items-center justify-center shrink-0">
                <Icon className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-[var(--color-foreground)]">
                  {card.title}
                </span>
                <span className="mt-0.5 block text-xs text-[var(--color-muted-foreground)]">
                  {card.subtitle}
                </span>
              </span>
              <ChevronRight className="h-5 w-5 text-[var(--color-muted-foreground)] shrink-0" />
            </button>
          );
        })}
      </div>

      <p className="pt-2 text-center font-mono-tabular text-[11px] text-[var(--color-muted-foreground)]">
        CFOP GAN i4 Trainer · Local-First IndexedDB
      </p>
    </div>
  );
}
