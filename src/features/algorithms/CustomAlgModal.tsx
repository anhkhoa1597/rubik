import { useState } from 'react';
import { X } from 'lucide-react';
import { formatAlg, parseAlg } from '../../modules/cube-engine';
import { computeNonSpoilingScrambles } from '../../modules/alg-catalog';
import { type CustomCaseRecord } from '../../modules/storage-backup';

interface CustomAlgModalProps {
  open: boolean;
  onClose: () => void;
  onSaveCases: (cases: CustomCaseRecord[]) => Promise<void>;
}

export function CustomAlgModal({ open, onClose, onSaveCases }: CustomAlgModalProps) {
  const [tab, setTab] = useState<'single' | 'bulk'>('single');
  const [name, setName] = useState('');
  const [group, setGroup] = useState('Custom CFOP');
  const [mode, setMode] = useState<'slot' | 'angle'>('angle');
  const [movesInput, setMovesInput] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const now = Date.now();

    if (tab === 'single') {
      if (!name.trim()) {
        setError('Hãy nhập tên công thức.');
        return;
      }
      try {
        const parsed = parseAlg(movesInput);
        if (parsed.length === 0) {
          setError('Hãy nhập chuỗi nước xoay hợp lệ.');
          return;
        }
        const canonical = formatAlg(parsed);
        setSaving(true);
        const scrambles = await computeNonSpoilingScrambles(canonical, 3);
        const rec: CustomCaseRecord = {
          id: `CUSTOM-${now}-${Math.random().toString(36).slice(2, 6)}`,
          subset: 'CUSTOM',
          group: group.trim() || 'Custom CFOP',
          name: name.trim(),
          mode,
          baseAlg: canonical,
          scrambles: scrambles.length > 0 ? scrambles : undefined,
          createdAt: now,
          updatedAt: now,
        };
        await onSaveCases([rec]);
        setSaving(false);
        setName('');
        setMovesInput('');
        onClose();
      } catch {
        setSaving(false);
        setError('Chuỗi nước xoay chứa ký hiệu không hợp lệ.');
      }
      return;
    }

    // Bulk import: each line `Name | Moves`
    const lines = bulkText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setError('Dán ít nhất 1 dòng theo định dạng: Tên case | Chuỗi alg');
      return;
    }

    const created: CustomCaseRecord[] = [];
    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i]!.split('|').map((p) => p.trim());
      if (parts.length < 2) {
        setError(`Dòng ${i + 1} sai định dạng (cần dấu | ngăn cách Tên | Alg).`);
        return;
      }
      try {
        const parsed = parseAlg(parts[1]!);
        if (parsed.length === 0) throw new Error('empty');
        created.push({
          id: `CUSTOM-${now}-${i}`,
          subset: 'CUSTOM',
          group: group.trim() || 'Bulk Import',
          name: parts[0]!,
          mode,
          baseAlg: formatAlg(parsed),
          createdAt: now,
          updatedAt: now,
        });
      } catch {
        setError(`Dòng ${i + 1} có ký hiệu nước xoay không hợp lệ: "${parts[1]}"`);
        return;
      }
    }

    setSaving(true);
    for (const rec of created) {
      const scrambles = await computeNonSpoilingScrambles(rec.baseAlg, 3);
      if (scrambles.length > 0) rec.scrambles = scrambles;
    }
    await onSaveCases(created);
    setSaving(false);
    setBulkText('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-alg-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <h2 id="custom-alg-modal-title" className="text-base font-semibold">
            Thêm công thức CFOP cá nhân (tự mở rộng 4 hướng)
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-[var(--color-muted-foreground)] hover:bg-[var(--color-surface-elevated)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-lg bg-[var(--color-background)] p-1">
          <button
            type="button"
            onClick={() => setTab('single')}
            className={`min-h-9 rounded-md text-xs font-medium cursor-pointer ${
              tab === 'single'
                ? 'bg-[var(--color-surface-elevated)] text-[var(--color-foreground)]'
                : 'text-[var(--color-muted-foreground)]'
            }`}
          >
            Thêm 1 công thức
          </button>
          <button
            type="button"
            onClick={() => setTab('bulk')}
            className={`min-h-9 rounded-md text-xs font-medium cursor-pointer ${
              tab === 'bulk'
                ? 'bg-[var(--color-surface-elevated)] text-[var(--color-foreground)]'
                : 'text-[var(--color-muted-foreground)]'
            }`}
          >
            Import hàng loạt
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs text-[var(--color-muted-foreground)] mb-1">
                Nhóm
              </label>
              <input
                type="text"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                className="w-full min-h-10 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--color-muted-foreground)] mb-1">
                Kiểu 4 hướng
              </label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as 'slot' | 'angle')}
                className="w-full min-h-10 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 text-xs"
              >
                <option value="angle">4 góc Last Layer (0°/90°/180°/270°)</option>
                <option value="slot">4 slot F2L/AF2L (FR/FL/BR/BL)</option>
              </select>
            </div>
          </div>

          {tab === 'single' ? (
            <>
              <div>
                <label className="block text-xs text-[var(--color-muted-foreground)] mb-1">
                  Tên case
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ví dụ: VLS 12 hoặc AF2L Back-Keyhole"
                  className="w-full min-h-10 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--color-muted-foreground)] mb-1">
                  Công thức gốc ({mode === 'slot' ? 'FR' : '0°'})
                </label>
                <input
                  type="text"
                  value={movesInput}
                  onChange={(e) => setMovesInput(e.target.value)}
                  placeholder="Ví dụ: R U' R' U' R' F R F'"
                  className="w-full min-h-10 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 font-mono-tabular text-xs"
                />
              </div>
            </>
          ) : (
            <div>
              <label className="block text-xs text-[var(--color-muted-foreground)] mb-1">
                Mỗi dòng: <code className="font-mono-tabular">Tên case | Chuỗi công thức</code>
              </label>
              <textarea
                rows={6}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={"VLS 1 | R U' R' U R U' R'\nVLS 2 | U' R U2 R' U R U' R'"}
                className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] p-3 font-mono-tabular text-xs"
              />
            </div>
          )}

          {error && <p className="text-xs text-[var(--color-destructive)]">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 px-4 rounded-lg border border-[var(--color-border)] text-xs text-[var(--color-muted-foreground)] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-11 px-4 rounded-lg bg-[var(--color-accent)] text-[var(--color-on-accent)] text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Đang tính scramble…' : 'Lưu công thức'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
