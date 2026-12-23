import { useState } from 'react';
import { Bluetooth, X } from 'lucide-react';
import { normalizeMacAddress } from '../modules/gan-ble';
import { useAppStore } from '../stores/useAppStore';

export function MacPromptModal() {
  const macPrompt = useAppStore((s) => s.macPrompt);
  const submitMacPrompt = useAppStore((s) => s.submitMacPrompt);
  const [rawMac, setRawMac] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!macPrompt) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeMacAddress(rawMac);
    if (!normalized) {
      setError('Địa chỉ MAC không hợp lệ (ví dụ: AA:BB:CC:DD:EE:FF).');
      return;
    }
    setError(null);
    setRawMac('');
    submitMacPrompt(normalized);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mac-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--color-ble)]/15 text-[var(--color-ble)]">
              <Bluetooth className="h-5 w-5" />
            </span>
            <div>
              <h2 id="mac-modal-title" className="text-base font-semibold">
                Nhập địa chỉ MAC cho {macPrompt.deviceName}
              </h2>
              <p className="text-xs text-[var(--color-muted-foreground)]">
                Chỉ cần nhập 1 lần — app sẽ tự lưu cho các lần kết nối sau.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => submitMacPrompt(null)}
            aria-label="Đóng hộp thoại MAC"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-[var(--color-muted-foreground)] hover:bg-[var(--color-surface-elevated)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-[var(--color-muted-foreground)]">
          Trình duyệt chưa đọc được MAC tự động từ gói Bluetooth. Bạn có thể xem MAC của GAN i4
          trong ứng dụng CubeStation hoặc mục <code className="font-mono-tabular text-[var(--color-foreground)]">chrome://bluetooth-internals</code>.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="gan-mac-input" className="block text-xs font-medium mb-1.5">
              Địa chỉ MAC (12 ký tự hex)
            </label>
            <input
              id="gan-mac-input"
              type="text"
              value={rawMac}
              onChange={(e) => {
                setRawMac(e.target.value);
                setError(null);
              }}
              placeholder="AA:BB:CC:DD:EE:FF"
              autoFocus
              className="w-full min-h-11 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-background)] px-3 py-2 font-mono-tabular text-sm uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
            />
            {error && (
              <p className="mt-1.5 text-xs text-[var(--color-destructive)]">{error}</p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => submitMacPrompt(null)}
              className="min-h-11 px-4 rounded-lg border border-[var(--color-border)] text-sm text-[var(--color-muted-foreground)] hover:bg-[var(--color-surface-elevated)] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="min-h-11 px-4 rounded-lg bg-[var(--color-accent)] text-[var(--color-on-accent)] text-sm font-semibold hover:brightness-110 cursor-pointer"
            >
              Lưu &amp; Kết nối
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
