import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Upload,
} from 'lucide-react';
import {
  decodeBackupCode,
  encodeBackupCode,
  exportDatabaseSnapshot,
  parseBackupJson,
  restoreBackupSnapshot,
} from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';

export function BackupRestorePanel() {
  const db = useAppStore((s) => s.db);
  const init = useAppStore((s) => s.init);
  const showToast = useAppStore((s) => s.showToast);

  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('merge');
  const [generatedCode, setGeneratedCode] = useState('');
  const [pasteCode, setPasteCode] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleGenerateCode = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const snap = await exportDatabaseSnapshot(db);
      const code = await encodeBackupCode(snap);
      setGeneratedCode(code);
      await navigator.clipboard?.writeText(code).catch(() => {});
      setStatusMessage(
        `Đã tạo & copy mã sao lưu (${code.length.toLocaleString()} ký tự). Dán sang thiết bị kia để đồng bộ.`,
      );
      showToast('Đã copy mã sao lưu CFOP1!', 'optimal');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Không thể tạo mã sao lưu.');
    }
  };

  const handleRestoreFromCode = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    if (!pasteCode.trim()) {
      setErrorMessage('Hãy dán mã sao lưu bắt đầu bằng CFOP1Z: hoặc CFOP1R:.');
      return;
    }
    try {
      const snap = await decodeBackupCode(pasteCode);
      const summary = await restoreBackupSnapshot(db, snap, restoreMode);
      await init(db);
      setPasteCode('');
      setStatusMessage(
        `Khôi phục thành công (${restoreMode === 'merge' ? 'Gộp thông minh' : 'Ghi đè'}): ${summary.solves} solves, ${summary.algPreferences} tùy chỉnh alg, ${summary.srsCards} thẻ SRS.`,
      );
      showToast('Khôi phục dữ liệu từ mã thành công!', 'optimal');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Mã sao lưu không hợp lệ.');
    }
  };

  const handleDownloadJson = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    const snap = await exportDatabaseSnapshot(db);
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const dateStr = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cfop-trainer-backup-${dateStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('Đã tải xuống file JSON sao lưu đầy đủ.');
    showToast('Đã xuất file backup JSON', 'optimal');
  };

  const handleUploadJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMessage(null);
    setStatusMessage(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const snap = parseBackupJson(text);
      const summary = await restoreBackupSnapshot(db, snap, restoreMode);
      await init(db);
      setStatusMessage(
        `Đã khôi phục từ ${file.name}: ${summary.solves} solves, ${summary.algPreferences} tùy chỉnh alg, ${summary.srsCards} thẻ SRS.`,
      );
      showToast('Khôi phục từ file JSON thành công!', 'optimal');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'File JSON không hợp lệ.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-4">
      <div>
        <h2 className="text-sm font-semibold">Sao lưu &amp; Chuyển dữ liệu (Điện thoại ↔ Laptop)</h2>
        <p className="text-xs text-[var(--color-muted-foreground)]">
          Toàn bộ dữ liệu lưu offline trên trình duyệt (IndexedDB). Dùng <strong>Mã sao lưu</strong> để copy-paste nhanh qua tin nhắn/ghi chú, hoặc tải <strong>File JSON</strong> để lưu trọn bộ chi tiết từng lượt giải.
        </p>
      </div>

      {/* Restore Mode Selector */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[var(--color-muted-foreground)]">Chế độ khi khôi phục:</span>
        <div className="inline-flex rounded-lg bg-[var(--color-background)] p-1 border border-[var(--color-border)]">
          <button
            type="button"
            onClick={() => setRestoreMode('merge')}
            className={`min-h-11 px-3 rounded-md cursor-pointer transition-colors ${
              restoreMode === 'merge'
                ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold'
                : 'text-[var(--color-muted-foreground)]'
            }`}
          >
            Gộp thông minh (Merge)
          </button>
          <button
            type="button"
            onClick={() => setRestoreMode('replace')}
            className={`min-h-11 px-3 rounded-md cursor-pointer transition-colors ${
              restoreMode === 'replace'
                ? 'bg-[var(--color-destructive)] text-[var(--color-on-destructive)] font-semibold'
                : 'text-[var(--color-muted-foreground)]'
            }`}
          >
            Ghi đè toàn bộ
          </button>
        </div>
      </div>

      {/* Compact Backup Code */}
      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
            <KeyRound className="h-4 w-4 text-[var(--color-accent)]" />
            <span>Mã sao lưu nén (CFOP1)</span>
          </span>
          <button
            type="button"
            onClick={() => void handleGenerateCode()}
            className="min-h-11 px-3.5 rounded-lg bg-[var(--color-accent)] text-[var(--color-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Tạo &amp; Copy mã</span>
          </button>
        </div>

        {generatedCode && (
          <textarea
            readOnly
            rows={3}
            data-testid="generated-backup-code"
            value={generatedCode}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 font-mono-tabular text-[11px] text-[var(--color-optimal)]"
          />
        )}

        <div className="space-y-2 pt-2 border-t border-[var(--color-border)]/70">
          <label htmlFor="paste-backup-code" className="block text-xs text-[var(--color-muted-foreground)]">
            Dán mã sao lưu từ thiết bị khác:
          </label>
          <textarea
            id="paste-backup-code"
            rows={2}
            value={pasteCode}
            onChange={(e) => setPasteCode(e.target.value)}
            placeholder="CFOP1Z:..."
            className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 font-mono-tabular text-xs focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
          />
          <button
            type="button"
            onClick={() => void handleRestoreFromCode()}
            className="min-h-11 px-3.5 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] text-xs font-medium cursor-pointer"
          >
            Khôi phục từ mã
          </button>
        </div>
      </div>

      {/* JSON File Export / Import */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => void handleDownloadJson()}
          className="min-h-11 px-4 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-background)] hover:bg-[var(--color-surface-elevated)] text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Download className="h-4 w-4 text-[var(--color-accent)]" />
          <span>Tải xuống File .JSON đầy đủ</span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="min-h-11 px-4 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-background)] hover:bg-[var(--color-surface-elevated)] text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Upload className="h-4 w-4 text-[var(--color-ble)]" />
          <span>Chọn File .JSON để khôi phục</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={(e) => void handleUploadJson(e)}
          className="hidden"
          aria-label="Nhập file sao lưu JSON"
        />
      </div>

      {statusMessage && (
        <p className="inline-flex items-center gap-1.5 text-xs text-[var(--color-optimal)]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{statusMessage}</span>
        </p>
      )}
      {errorMessage && (
        <p role="alert" className="text-xs text-[var(--color-destructive)]">
          {errorMessage}
        </p>
      )}
    </section>
  );
}
