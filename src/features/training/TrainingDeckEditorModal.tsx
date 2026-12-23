import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Play,
  Plus,
  Repeat,
  Save,
  Search,
  Shuffle,
  Star,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  ALL_CFOP_SUBSETS,
  getAllDirectionsForMode,
  resolveDirectionalCase,
  type CatalogCase,
  type CfopSubset,
} from '../../modules/alg-catalog';
import { type DirectionId } from '../../modules/cube-engine';
import {
  type AlgPreferenceRecord,
  type TrainingDeckRecord,
  type TrainingQueueMode,
} from '../../modules/storage-backup';
import { type TrainingMode } from '../../modules/srs-training';
import { CaseSvgPreview } from '../algorithms/CaseSvgPreview';

interface TrainingDeckEditorModalProps {
  open: boolean;
  initialDeck: TrainingDeckRecord | null;
  allCases: readonly CatalogCase[];
  prefs: readonly AlgPreferenceRecord[];
  defaultQueueMode: TrainingQueueMode;
  defaultDrillCount: number;
  defaultTrainingMode: TrainingMode;
  onClose: () => void;
  onSave: (deck: TrainingDeckRecord, startImmediately: boolean) => Promise<void>;
}

type PickerTab = CfopSubset | 'SELECTED';

const SUBSET_TABS: readonly PickerTab[] = [
  'SELECTED',
  'PLL',
  'OLL',
  'F2L',
  'AF2L',
  'COLL',
  'WV',
  'ZBLL',
  'OLLCP',
  'CUSTOM',
];

const PAGE_SIZE = 48;

function makeDirectionalId(caseId: string, dir: DirectionId): string {
  return `${caseId}::${dir}`;
}

function getPrimaryDirection(mode: 'slot' | 'angle'): DirectionId {
  return mode === 'slot' ? 'FR' : '0';
}

export function TrainingDeckEditorModal({
  open,
  initialDeck,
  allCases,
  prefs,
  defaultQueueMode,
  defaultDrillCount,
  defaultTrainingMode,
  onClose,
  onSave,
}: TrainingDeckEditorModalProps) {
  const [name, setName] = useState('');
  const [queueMode, setQueueMode] = useState<TrainingQueueMode>('random');
  const [trainingMode, setTrainingMode] = useState<TrainingMode>('auto');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<PickerTab>('PLL');
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(initialDeck?.name ?? '');
    setQueueMode(initialDeck?.queueMode ?? defaultQueueMode);
    setTrainingMode(initialDeck?.trainingMode ?? defaultTrainingMode);
    setSelectedIds(initialDeck ? [...initialDeck.directionalIds] : []);
    setActiveTab(initialDeck && initialDeck.directionalIds.length > 0 ? 'SELECTED' : 'PLL');
    setSelectedGroup('ALL');
    setSearchQuery('');
    setVisibleLimit(PAGE_SIZE);
    setError(null);
    setSaving(false);
  }, [open, initialDeck, defaultQueueMode, defaultTrainingMode]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const starredSet = useMemo(
    () => new Set(prefs.filter((p) => p.starred).map((p) => p.directionalId)),
    [prefs],
  );

  const selectedCaseIds = useMemo(() => {
    const ids = new Set<string>();
    for (const dId of selectedIds) {
      const idx = dId.lastIndexOf('::');
      if (idx > 0) ids.add(dId.slice(0, idx));
    }
    return ids;
  }, [selectedIds]);

  const subsetCounts = useMemo(() => {
    const counts = new Map<CfopSubset, number>();
    for (const c of allCases) {
      counts.set(c.subset, (counts.get(c.subset) ?? 0) + 1);
    }
    return counts;
  }, [allCases]);

  const casesForTab = useMemo(() => {
    if (activeTab === 'SELECTED') {
      return allCases.filter((c) => selectedCaseIds.has(c.id));
    }
    return allCases.filter((c) => c.subset === activeTab);
  }, [allCases, activeTab, selectedCaseIds]);

  const groupsInTab = useMemo(() => {
    const set = new Set<string>();
    for (const c of casesForTab) set.add(c.group);
    return Array.from(set);
  }, [casesForTab]);

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return casesForTab.filter((c) => {
      if (selectedGroup !== 'ALL' && c.group !== selectedGroup) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q) ||
        c.subset.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q)
      );
    });
  }, [casesForTab, selectedGroup, searchQuery]);

  const visibleCases = useMemo(
    () => filteredCases.slice(0, visibleLimit),
    [filteredCases, visibleLimit],
  );

  if (!open) return null;

  const toggleDirectionalId = (directionalId: string) => {
    setError(null);
    setSelectedIds((prev) =>
      prev.includes(directionalId)
        ? prev.filter((id) => id !== directionalId)
        : [...prev, directionalId],
    );
  };

  const toggleAll4DirectionsForCase = (baseCase: CatalogCase) => {
    setError(null);
    const dirs = getAllDirectionsForMode(baseCase.mode);
    const dirIds = dirs.map((d) => makeDirectionalId(baseCase.id, d));
    const allSelected = dirIds.every((id) => selectedSet.has(id));
    setSelectedIds((prev) => {
      if (allSelected) {
        const drop = new Set(dirIds);
        return prev.filter((id) => !drop.has(id));
      }
      const next = [...prev];
      const existing = new Set(prev);
      for (const id of dirIds) {
        if (!existing.has(id)) {
          next.push(id);
          existing.add(id);
        }
      }
      return next;
    });
  };

  const handleBulkSelectPrimary = () => {
    setError(null);
    setSelectedIds((prev) => {
      const next = [...prev];
      const existing = new Set(prev);
      for (const c of filteredCases) {
        const dId = makeDirectionalId(c.id, getPrimaryDirection(c.mode));
        if (!existing.has(dId)) {
          next.push(dId);
          existing.add(dId);
        }
      }
      return next;
    });
  };

  const handleBulkSelectAll4 = () => {
    setError(null);
    setSelectedIds((prev) => {
      const next = [...prev];
      const existing = new Set(prev);
      for (const c of filteredCases) {
        for (const d of getAllDirectionsForMode(c.mode)) {
          const dId = makeDirectionalId(c.id, d);
          if (!existing.has(dId)) {
            next.push(dId);
            existing.add(dId);
          }
        }
      }
      return next;
    });
  };

  const handleBulkAddStarred = () => {
    setError(null);
    setSelectedIds((prev) => {
      const next = [...prev];
      const existing = new Set(prev);
      for (const c of filteredCases) {
        for (const d of getAllDirectionsForMode(c.mode)) {
          const dId = makeDirectionalId(c.id, d);
          if (starredSet.has(dId) && !existing.has(dId)) {
            next.push(dId);
            existing.add(dId);
          }
        }
      }
      return next;
    });
  };

  const handleBulkClearVisible = () => {
    const drop = new Set<string>();
    for (const c of filteredCases) {
      for (const d of getAllDirectionsForMode(c.mode)) {
        drop.add(makeDirectionalId(c.id, d));
      }
    }
    setSelectedIds((prev) => prev.filter((id) => !drop.has(id)));
  };

  const handleSaveDeck = async (startImmediately: boolean) => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Hãy nhập tên cho phiên tập này (ví dụ: PLL tốc độ, F2L góc sau...).');
      return;
    }
    if (selectedIds.length === 0) {
      setError('Hãy chọn ít nhất 1 công thức để lưu vào phiên tập.');
      return;
    }
    setSaving(true);
    setError(null);
    const now = Date.now();
    const record: TrainingDeckRecord = {
      id: initialDeck?.id ?? `tdeck-${now}-${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      directionalIds: selectedIds,
      queueMode,
      drillCount: initialDeck?.drillCount ?? defaultDrillCount,
      trainingMode,
      createdAt: initialDeck?.createdAt ?? now,
      updatedAt: now,
    };
    try {
      await onSave(record, startImmediately);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const getPreview = (c: CatalogCase) => {
    return resolveDirectionalCase(c, getPrimaryDirection(c.mode));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="training-deck-editor-title"
    >
      <div className="w-full sm:max-w-4xl h-[93dvh] sm:h-[88dvh] rounded-t-3xl sm:rounded-2xl border border-[var(--color-border-strong)] bg-[var(--color-background)] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="min-w-0">
            <h2
              id="training-deck-editor-title"
              className="text-base font-semibold truncate text-[var(--color-foreground)]"
            >
              {initialDeck ? 'Chỉnh sửa phiên tập riêng' : 'Tạo phiên tập riêng mới'}
            </h2>
            <p className="text-[11px] text-[var(--color-muted-foreground)] truncate">
              Chọn chính xác công thức &amp; góc muốn luyện, lưu lại để tập mọi lúc
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="rounded-full bg-[var(--color-accent)]/15 border border-[var(--color-accent)]/35 px-2.5 py-1 font-mono-tabular text-xs font-semibold text-[var(--color-accent)] whitespace-nowrap">
              {selectedIds.length} công thức
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng trình tạo phiên tập"
              className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full bg-[var(--color-surface-elevated)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {/* Session Name + Queue Mode + Drill Count */}
          <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="deck-name-input"
                  className="block text-xs font-medium text-[var(--color-muted-foreground)] mb-1.5"
                >
                  Tên phiên tập
                </label>
                <input
                  id="deck-name-input"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(null);
                  }}
                  placeholder="Ví dụ: PLL tốc độ, OLL nhóm chấm, F2L góc sau..."
                  className="w-full min-h-11 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-background)] px-3 text-sm text-[var(--color-foreground)] focus:outline-none focus:border-[var(--color-accent)]"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-[var(--color-muted-foreground)] mb-1.5">
                  Gợi ý công thức
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['auto', 'Tự động'],
                      ['learn', 'Learn'],
                      ['drill', 'Blind'],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTrainingMode(m)}
                      className={`min-h-11 rounded-xl text-xs font-medium border cursor-pointer transition-colors ${
                        trainingMode === m
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)] font-semibold'
                          : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Scramble Queue Mode: Random | Loop | Drill */}
            <div className="space-y-2 pt-2 border-t border-[var(--color-border)]/70">
              <span className="block text-xs font-medium text-[var(--color-muted-foreground)]">
                Chế độ scramble khi luyện
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    {
                      id: 'random' as const,
                      label: 'Ngẫu nhiên',
                      desc: 'Đảo case & scramble',
                      icon: Shuffle,
                    },
                    {
                      id: 'loop' as const,
                      label: 'Lặp vòng (Loop)',
                      desc: 'Chạy lần lượt xoay vòng',
                      icon: Repeat,
                    },
                    {
                      id: 'drill' as const,
                      label: 'Drill',
                      desc: 'Lặp 1 công thức + ghi TB',
                      icon: Target,
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = queueMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setQueueMode(item.id)}
                      className={`min-h-14 rounded-xl border p-2.5 text-left flex flex-col justify-between gap-1 cursor-pointer transition-colors ${
                        active
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-foreground)]'
                          : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Icon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            active ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted-foreground)]'
                          }`}
                        />
                        <span className="text-xs font-semibold leading-tight">{item.label}</span>
                      </div>
                      <span className="text-[10px] leading-tight text-[var(--color-muted-foreground)] hidden sm:inline">
                        {item.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Subset Tabs & Search */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
              {SUBSET_TABS.map((tab) => {
                if (tab === 'CUSTOM' && (subsetCounts.get('CUSTOM') ?? 0) === 0) return null;
                const active = activeTab === tab;
                const label =
                  tab === 'SELECTED'
                    ? `Đã chọn (${selectedIds.length})`
                    : `${tab} (${subsetCounts.get(tab) ?? 0})`;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab);
                      setSelectedGroup('ALL');
                      setVisibleLimit(PAGE_SIZE);
                    }}
                    className={`min-h-10 px-3 rounded-xl font-mono-tabular text-xs whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                      active
                        ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Search + Bulk Selection Controls */}
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-[var(--color-muted-foreground)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  placeholder="Tìm nhanh theo tên hoặc nhóm (ví dụ: T perm, Sune, Dot, F2L 1)..."
                  className="w-full min-h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] pl-9 pr-3 text-xs sm:text-sm focus:outline-none focus:border-[var(--color-accent)]"
                />
              </div>

              {groupsInTab.length > 1 && (
                <select
                  aria-label="Lọc theo nhóm"
                  value={selectedGroup}
                  onChange={(e) => {
                    setSelectedGroup(e.target.value);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className="h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-xs text-[var(--color-foreground)] cursor-pointer"
                >
                  <option value="ALL">Tất cả nhóm ({groupsInTab.length})</option>
                  {groupsInTab.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Quick Batch Selection Strip */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={handleBulkSelectPrimary}
                className="min-h-9 px-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-accent)] text-[var(--color-foreground)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                <span>Chọn góc chuẩn (0°/FR)</span>
              </button>
              <button
                type="button"
                onClick={handleBulkSelectAll4}
                className="min-h-9 px-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-accent)] text-[var(--color-foreground)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                <span>Chọn đủ 4 hướng</span>
              </button>
              <button
                type="button"
                onClick={handleBulkAddStarred}
                className="min-h-9 px-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-accent)] text-[var(--color-foreground)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Star className="h-3.5 w-3.5 text-[var(--color-accent)]" />
                <span>Thêm case gắn *</span>
              </button>
              <button
                type="button"
                onClick={handleBulkClearVisible}
                className="min-h-9 px-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] hover:border-[var(--color-destructive)]/60 text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive-text)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Bỏ chọn mục đang hiển thị</span>
              </button>
            </div>
          </div>

          {/* Case Selection Grid */}
          {visibleCases.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--color-border-strong)] bg-[var(--color-surface)]/50 p-6 text-center space-y-2">
              <p className="text-sm font-medium text-[var(--color-foreground)]">
                {activeTab === 'SELECTED'
                  ? 'Chưa chọn công thức nào trong phiên này'
                  : 'Không tìm thấy công thức khớp từ khóa'}
              </p>
              {activeTab === 'SELECTED' && (
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  Hãy chuyển sang các tab {ALL_CFOP_SUBSETS.slice(0, 4).join(', ')}... ở trên để chọn công thức bạn muốn luyện.
                </p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {visibleCases.map((c) => {
                const dirs = getAllDirectionsForMode(c.mode);
                const selectedDirsCount = dirs.filter((d) =>
                  selectedSet.has(makeDirectionalId(c.id, d)),
                ).length;
                const allSelected = selectedDirsCount === dirs.length;
                const anySelected = selectedDirsCount > 0;
                const primaryDir = getPrimaryDirection(c.mode);

                return (
                  <div
                    key={c.id}
                    className={`rounded-xl border p-3 flex flex-col gap-2.5 transition-colors ${
                      anySelected
                        ? 'border-[var(--color-accent)]/70 bg-[var(--color-accent)]/8'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => toggleDirectionalId(makeDirectionalId(c.id, primaryDir))}
                        aria-label={`Chọn hoặc bỏ chọn ${c.name} góc chuẩn`}
                        className="shrink-0 rounded-lg bg-[var(--color-background)] p-1 border border-[var(--color-border)] cursor-pointer hover:border-[var(--color-accent)]"
                      >
                        {(() => {
                          const preview = getPreview(c);
                          return (
                            <CaseSvgPreview
                              setup={preview.previewSetup}
                              size={44}
                              subset={c.subset}
                              direction={primaryDir}
                              cameraSlot={preview.previewCamera}
                            />
                          );
                        })()}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleDirectionalId(makeDirectionalId(c.id, primaryDir))}
                            className="text-left text-sm font-semibold truncate hover:text-[var(--color-accent)] cursor-pointer"
                          >
                            {c.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleAll4DirectionsForCase(c)}
                            className={`min-h-7 px-2 rounded-md font-mono-tabular text-[11px] font-semibold shrink-0 cursor-pointer transition-colors ${
                              allSelected
                                ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)]'
                                : 'bg-[var(--color-background)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] border border-[var(--color-border)]'
                            }`}
                          >
                            {allSelected ? '4/4 ✓' : '+4 hướng'}
                          </button>
                        </div>
                        <p className="text-[11px] text-[var(--color-muted-foreground)] truncate">
                          {c.subset} · {c.group}
                        </p>
                      </div>
                    </div>

                    {/* 4-direction pills */}
                    <div className="grid grid-cols-4 gap-1">
                      {dirs.map((dir) => {
                        const dId = makeDirectionalId(c.id, dir);
                        const isPicked = selectedSet.has(dId);
                        const isStar = starredSet.has(dId);
                        return (
                          <button
                            key={dir}
                            type="button"
                            onClick={() => toggleDirectionalId(dId)}
                            className={`min-h-9 rounded-lg font-mono-tabular text-xs font-medium border inline-flex items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                              isPicked
                                ? 'border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold'
                                : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                            }`}
                          >
                            <span>{c.mode === 'angle' ? `${dir}°` : dir}</span>
                            {isStar && (
                              <Star
                                className={`h-2.5 w-2.5 ${
                                  isPicked
                                    ? 'fill-[var(--color-on-accent)] text-[var(--color-on-accent)]'
                                    : 'fill-[var(--color-accent)] text-[var(--color-accent)]'
                                }`}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredCases.length > visibleLimit && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setVisibleLimit((v) => v + PAGE_SIZE)}
                className="min-h-11 px-4 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-foreground)] hover:border-[var(--color-accent)] cursor-pointer"
              >
                Hiển thị thêm ({filteredCases.length - visibleLimit} case còn lại)
              </button>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div
          className="shrink-0 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 sm:px-5 py-3 space-y-2"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          {error && (
            <p role="alert" className="text-xs font-medium text-[var(--color-destructive-text)]">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-[var(--color-muted-foreground)] font-mono-tabular">
              Đã chọn <strong className="text-[var(--color-foreground)]">{selectedIds.length}</strong>{' '}
              công thức
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 px-3 sm:px-3.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] text-xs font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] whitespace-nowrap cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveDeck(false)}
                className="min-h-11 px-3 sm:px-4 rounded-xl border border-[var(--color-accent)]/60 bg-[var(--color-accent)]/12 text-xs font-semibold text-[var(--color-accent)] inline-flex items-center gap-1.5 whitespace-nowrap hover:bg-[var(--color-accent)]/20 cursor-pointer disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5 shrink-0" />
                <span>Lưu phiên</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveDeck(true)}
                className="min-h-11 px-3 sm:px-4 rounded-xl bg-[var(--color-accent)] text-[var(--color-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap hover:brightness-110 cursor-pointer disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5 shrink-0" />
                <span>Lưu &amp; Luyện ngay</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
