import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Dumbbell,
  Eye,
  Plus,
  Search,
  Star,
  Timer,
} from 'lucide-react';
import { type DirectionId } from '../../modules/cube-engine';
import {
  ALL_CFOP_SUBSETS,
  getAllDirectionsForMode,
  loadAllSubsets,
  resolveDirectionalCase,
  type CatalogCase,
  type CfopSubset,
} from '../../modules/alg-catalog';
import { buildTrainingDeck, type TrainingMode } from '../../modules/srs-training';
import {
  makeDirectionalId,
  setSelectedVariant,
  toggleStarDirection,
  upsertCustomVariant,
  type AlgPreferenceRecord,
  type CustomAlgVariantRecord,
  type CustomCaseRecord,
  type SrsCardRecord,
} from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';
import { useTrainingStore } from '../training/useTrainingStore';
import { CaseDetailSheet } from './CaseDetailSheet';
import { CaseSvgPreview } from './CaseSvgPreview';
import { CustomAlgModal } from './CustomAlgModal';

export type SubsetFilter = 'ALL' | 'F2L_GROUP' | CfopSubset;
type SortKey = 'name' | 'totalTime' | 'execTime' | 'recogTime' | 'memorization' | 'occurrences';
type MasteryFilter = 'all' | 'known' | 'unknown' | 'starred' | 'habit';

interface AlgorithmsPageProps {
  initialSubset?: SubsetFilter;
  onBackToHub?: () => void;
}

const SORT_OPTIONS: readonly { id: SortKey; label: string }[] = [
  { id: 'name', label: 'Name' },
  { id: 'totalTime', label: 'Total Time' },
  { id: 'execTime', label: 'Execution Time' },
  { id: 'recogTime', label: 'Recognition Time' },
  { id: 'memorization', label: 'Memorization' },
  { id: 'occurrences', label: 'Occurrences' },
];

const SUBSET_TABS: readonly { id: SubsetFilter; label: string }[] = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'F2L_GROUP', label: 'F2L + AF2L' },
  ...ALL_CFOP_SUBSETS.filter((s) => s !== 'F2L' && s !== 'AF2L').map((s) => ({
    id: s,
    label: s,
  })),
  { id: 'CUSTOM', label: 'Custom' },
];

export function AlgorithmsPage({
  initialSubset = 'F2L_GROUP',
  onBackToHub,
}: AlgorithmsPageProps = {}) {
  const db = useAppStore((s) => s.db);
  const coreCases = useAppStore((s) => s.coreCases);
  const showToast = useAppStore((s) => s.showToast);
  const setRoute = useAppStore((s) => s.setRoute);
  const dataSubRoute = useAppStore((s) => s.dataSubRoute);
  const setDataSubRoute = useAppStore((s) => s.setDataSubRoute);
  const pendingAlgorithmTarget = useAppStore((s) => s.pendingAlgorithmTarget);
  const clearPendingAlgorithmTarget = useAppStore((s) => s.clearPendingAlgorithmTarget);
  const registerGestureListener = useAppStore((s) => s.registerGestureListener);
  const registerBackHandler = useAppStore((s) => s.registerBackHandler);
  const startDirectDeck = useTrainingStore((s) => s.startDirectDeck);

  const [loading, setLoading] = useState(true);
  const [cases, setCases] = useState<CatalogCase[]>([]);
  const [prefs, setPrefs] = useState<AlgPreferenceRecord[]>([]);
  const [srsCards, setSrsCards] = useState<SrsCardRecord[]>([]);

  const [subsetFilter, setSubsetFilter] = useState<SubsetFilter>(initialSubset);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('name');
  const [sortDesc, setSortDesc] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [masteryFilter, setMasteryFilter] = useState<MasteryFilter>('all');
  const [basicF2lOpen, setBasicF2lOpen] = useState(true);
  const [advF2lOpen, setAdvF2lOpen] = useState(true);

  const [selectedCase, setSelectedCase] = useState<CatalogCase | null>(null);
  const [selectedDir, setSelectedDir] = useState<DirectionId>('FR');
  const [customModalOpen, setCustomModalOpen] = useState(false);

  const listParentRef = useRef<HTMLDivElement | null>(null);
  const sortWrapRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (sortWrapRef.current && !sortWrapRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [sortMenuOpen]);

  useEffect(() => {
    setSubsetFilter(initialSubset);
    setGroupFilter('ALL');
  }, [initialSubset]);

  // Fixed [L4] back handler: close CustomAlgModal or CaseDetailSheet before falling through to Data Hub
  useEffect(() => {
    return registerBackHandler(() => {
      if (customModalOpen) {
        setCustomModalOpen(false);
        return true;
      }
      if (selectedCase !== null) {
        setSelectedCase(null);
        setDataSubRoute({ kind: 'algorithms', subset: subsetFilter });
        return true;
      }
      if (filtersOpen) {
        setFiltersOpen(false);
        return true;
      }
      return false;
    });
  }, [registerBackHandler, customModalOpen, selectedCase, filtersOpen, setDataSubRoute, subsetFilter]);

  // Close CaseDetailSheet when browser Back (`popstate`) returns to the subset list URL without a caseId
  useEffect(() => {
    if (
      selectedCase &&
      !pendingAlgorithmTarget &&
      dataSubRoute.kind === 'algorithms' &&
      !dataSubRoute.caseId
    ) {
      setSelectedCase(null);
    }
  }, [dataSubRoute, pendingAlgorithmTarget, selectedCase]);

  const reloadData = useCallback(async () => {
    setLoading(true);
    const [builtIn, customRecs, prefList, srsList] = await Promise.all([
      loadAllSubsets(),
      db.customCases.toArray(),
      db.algPreferences.toArray(),
      db.srsCards.toArray(),
    ]);
    const customCatalog: CatalogCase[] = customRecs.map((c) => ({
      id: c.id,
      subset: 'CUSTOM',
      group: c.group,
      name: c.name,
      mode: c.mode,
      baseAlg: c.baseAlg,
      variants: [{ moves: c.baseAlg, usagePct: null, usageSource: 'custom' }],
      scrambles: c.scrambles,
    }));
    if (!mountedRef.current) return;
    setCases([...builtIn, ...customCatalog]);
    setPrefs(prefList);
    setSrsCards(srsList);
    setLoading(false);
  }, [db]);

  useEffect(() => {
    void reloadData();
  }, [reloadData]);

  // Auto-open exact case & direction when deep-linked from SolveAnalysisDrawer / HabitBanner pills
  // Resolves core CFOP cases (F2L/AF2L/OLL/PLL) instantly from in-memory coreCases with zero delay,
  // and resolves ZBLL/OLLCP/COLL/WV/CUSTOM as soon as full catalog finishes loading.
  useEffect(() => {
    if (!pendingAlgorithmTarget) return;
    const pool = cases.length > 0 ? cases : coreCases;
    if (pool.length === 0) return;

    const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, '-');
    const targetId = pendingAlgorithmTarget.caseId;
    const matched =
      pool.find((c) => c.id === targetId) ??
      pool.find((c) => norm(c.id) === norm(targetId) || norm(c.name) === norm(targetId));

    if (matched) {
      const nextSubset: SubsetFilter =
        matched.subset === 'F2L' || matched.subset === 'AF2L' ? 'F2L_GROUP' : matched.subset;
      const validDirs = getAllDirectionsForMode(matched.mode);
      const targetDir: DirectionId =
        pendingAlgorithmTarget.direction && validDirs.includes(pendingAlgorithmTarget.direction)
          ? pendingAlgorithmTarget.direction
          : validDirs[0]!;
      setSubsetFilter(nextSubset);
      setSearch('');
      setGroupFilter('ALL');
      setMasteryFilter('all');
      setSelectedCase(matched);
      setSelectedDir(targetDir);
      clearPendingAlgorithmTarget();
      return;
    }

    if (!loading) {
      clearPendingAlgorithmTarget();
    }
  }, [loading, pendingAlgorithmTarget, cases, coreCases, clearPendingAlgorithmTarget]);

  const prefsMap = useMemo(
    () => new Map(prefs.map((p) => [p.directionalId, p])),
    [prefs],
  );
  const srsMap = useMemo(
    () => new Map(srsCards.map((c) => [c.directionalId, c])),
    [srsCards],
  );

  // Per-case aggregate metrics across all 4 directions for sorting & status badges
  const caseMetaMap = useMemo(() => {
    const map = new Map<
      string,
      {
        starredCount: number;
        habitCount: number;
        known: boolean;
        memScore: number;
        totalMs: number;
        recogMs: number;
        execMs: number;
        reps: number;
      }
    >();

    for (const c of cases) {
      const dirs = getAllDirectionsForMode(c.mode);
      let starredCount = 0;
      let habitCount = 0;
      let reps = 0;
      let bestMem = 0;
      let recogSum = 0;
      let execSum = 0;
      let timedCount = 0;

      for (const d of dirs) {
        const dId = makeDirectionalId(c.id, d);
        const pref = prefsMap.get(dId);
        const srs = srsMap.get(dId);
        if (pref?.starred) starredCount++;
        if (srs?.habitFlagged) habitCount++;
        if (srs) {
          reps += srs.reps;
          const m =
            srs.stage === 'review' ? 95 : srs.stage === 'fade' ? 60 : srs.stage === 'learn' ? 30 : 10;
          if (m > bestMem) bestMem = m;
          if (srs.medianExecMs !== null) {
            recogSum += srs.medianRecogMs ?? 0;
            execSum += srs.medianExecMs;
            timedCount++;
          }
        }
      }

      const recogMs = timedCount > 0 ? recogSum / timedCount : 99_999;
      const execMs = timedCount > 0 ? execSum / timedCount : 99_999;
      map.set(c.id, {
        starredCount,
        habitCount,
        known: starredCount > 0 || bestMem >= 60,
        memScore: bestMem,
        totalMs: timedCount > 0 ? recogMs + execMs : 99_999,
        recogMs,
        execMs,
        reps,
      });
    }
    return map;
  }, [cases, prefsMap, srsMap]);

  const subsetCases = useMemo(() => {
    return cases.filter((c) => {
      if (subsetFilter === 'ALL') return true;
      if (subsetFilter === 'F2L_GROUP') return c.subset === 'F2L' || c.subset === 'AF2L';
      return c.subset === subsetFilter;
    });
  }, [cases, subsetFilter]);

  // Shape / Group progress counters for FILTERS drawer (Img 19 & 35!)
  const groupCounters = useMemo(() => {
    const groups = new Map<string, { total: number; known: number }>();
    for (const c of subsetCases) {
      const entry = groups.get(c.group) ?? { total: 0, known: 0 };
      entry.total++;
      if (caseMetaMap.get(c.id)?.known) entry.known++;
      groups.set(c.group, entry);
    }
    return [...groups.entries()].map(([name, counts]) => ({ name, ...counts }));
  }, [subsetCases, caseMetaMap]);

  const filteredCases = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = subsetCases.filter((c) => {
      if (groupFilter !== 'ALL' && c.group !== groupFilter) return false;
      if (q) {
        const hay = `${c.name} ${c.group} ${c.subset} ${c.baseAlg}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const meta = caseMetaMap.get(c.id);
      if (masteryFilter === 'known' && !meta?.known) return false;
      if (masteryFilter === 'unknown' && meta?.known) return false;
      if (masteryFilter === 'starred' && (meta?.starredCount ?? 0) === 0) return false;
      if (masteryFilter === 'habit' && (meta?.habitCount ?? 0) === 0) return false;
      return true;
    });

    const sorted = [...list].sort((a, b) => {
      const ma = caseMetaMap.get(a.id);
      const mb = caseMetaMap.get(b.id);
      let cmp = 0;
      if (sortBy === 'name') {
        cmp = a.name.localeCompare(b.name, undefined, { numeric: true });
      } else if (sortBy === 'totalTime') {
        cmp = (ma?.totalMs ?? 99_999) - (mb?.totalMs ?? 99_999);
      } else if (sortBy === 'execTime') {
        cmp = (ma?.execMs ?? 99_999) - (mb?.execMs ?? 99_999);
      } else if (sortBy === 'recogTime') {
        cmp = (ma?.recogMs ?? 99_999) - (mb?.recogMs ?? 99_999);
      } else if (sortBy === 'memorization') {
        cmp = (mb?.memScore ?? 0) - (ma?.memScore ?? 0);
      } else {
        cmp = (mb?.reps ?? 0) - (ma?.reps ?? 0);
      }
      return sortDesc ? -cmp : cmp;
    });

    return sorted;
  }, [subsetCases, groupFilter, search, masteryFilter, sortBy, sortDesc, caseMetaMap]);

  const [gridCols, setGridCols] = useState(() => {
    if (typeof window === 'undefined') return 3;
    if (window.innerWidth >= 1320) return 5;
    if (window.innerWidth >= 1024) return 4;
    return 3;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      if (window.innerWidth >= 1320) setGridCols(5);
      else if (window.innerWidth >= 1024) setGridCols(4);
      else setGridCols(3);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Pack filtered cases into responsive virtualized rows (3 mobile/tablet / 4 laptop / 5 desktop)
  const virtualRows = useMemo(() => {
    const rows: CatalogCase[][] = [];
    for (let i = 0; i < filteredCases.length; i += gridCols) {
      rows.push(filteredCases.slice(i, i + gridCols));
    }
    return rows;
  }, [filteredCases, gridCols]);

  const rowVirtualizer = useVirtualizer({
    count: virtualRows.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => (gridCols >= 4 ? 166 : 146),
    overscan: 5,
  });

  const handleToggleStar = useCallback(
    async (caseId: string, dir: DirectionId, force?: boolean) => {
      const updated = await toggleStarDirection(db, caseId, dir, force);
      setPrefs((prev) => [
        ...prev.filter((p) => p.directionalId !== updated.directionalId),
        updated,
      ]);
    },
    [db],
  );

  const handleStarAll4 = useCallback(
    async (baseCase: CatalogCase) => {
      const dirs = getAllDirectionsForMode(baseCase.mode);
      const updatedList: AlgPreferenceRecord[] = [];
      for (const dir of dirs) {
        updatedList.push(await toggleStarDirection(db, baseCase.id, dir, true));
      }
      const ids = new Set(updatedList.map((u) => u.directionalId));
      setPrefs((prev) => [...prev.filter((p) => !ids.has(p.directionalId)), ...updatedList]);
      showToast(`Đã gắn sao (*) cả 4 hướng cho ${baseCase.name}`, 'optimal');
    },
    [db, showToast],
  );

  const handleSelectVariant = useCallback(
    async (caseId: string, dir: DirectionId, variantId: string) => {
      const updated = await setSelectedVariant(db, caseId, dir, variantId);
      setPrefs((prev) => [
        ...prev.filter((p) => p.directionalId !== updated.directionalId),
        updated,
      ]);
      showToast('Đã chọn công thức chính cho hướng này', 'optimal');
    },
    [db, showToast],
  );

  const handleAddCustomVariant = useCallback(
    async (caseId: string, dir: DirectionId, variant: CustomAlgVariantRecord) => {
      const updated = await upsertCustomVariant(db, caseId, dir, variant, true);
      setPrefs((prev) => [
        ...prev.filter((p) => p.directionalId !== updated.directionalId),
        updated,
      ]);
      showToast('Đã thêm & chọn công thức cá nhân', 'optimal');
    },
    [db, showToast],
  );

  const handleSaveCustomCases = useCallback(
    async (records: CustomCaseRecord[]) => {
      await db.customCases.bulkPut(records);
      await reloadData();
      setSubsetFilter('CUSTOM');
      showToast(`Đã thêm ${records.length} công thức cá nhân (tự mở rộng 4 hướng)`, 'optimal');
    },
    [db, reloadData, showToast],
  );

  const handlePracticeDirection = useCallback(
    (baseCase: CatalogCase, dir: DirectionId, mode: TrainingMode = 'auto') => {
      const deck = buildTrainingDeck({
        cases: [baseCase],
        prefs,
        srsCards,
        filter: { source: 'subset', directions: [dir], limit: 1 },
      });
      if (deck.length > 0) {
        startDirectDeck(deck, mode, { returnRouteOnExit: 'algorithms' });
        setSelectedCase(null);
        setRoute('training');
      }
    },
    [prefs, srsCards, startDirectDeck, setRoute],
  );

  const handleDrillFiltered = () => {
    const deck = buildTrainingDeck({
      cases: filteredCases.slice(0, 60),
      prefs,
      srsCards,
      filter: {
        source:
          masteryFilter === 'habit'
            ? 'habit'
            : masteryFilter === 'starred'
              ? 'starred'
              : 'subset',
        limit: 40,
      },
    });
    if (deck.length === 0) {
      showToast('Không có case nào để luyện trong bộ lọc hiện tại.', 'warning');
      return;
    }
    startDirectDeck(deck, 'auto');
    setRoute('training');
  };

  // Wire GAN i4 Algorithms gestures
  useEffect(() => {
    return registerGestureListener((trigger) => {
      if (!selectedCase) return;
      const dirs = getAllDirectionsForMode(selectedCase.mode);
      const curDirIdx = Math.max(0, dirs.indexOf(selectedDir));
      const curCaseIdx = filteredCases.findIndex((c) => c.id === selectedCase.id);

      if (trigger.action === 'ALGS_CYCLE_DIR_NEXT') {
        setSelectedDir(dirs[(curDirIdx + 1) % dirs.length]!);
      } else if (trigger.action === 'ALGS_CYCLE_DIR_PREV') {
        setSelectedDir(dirs[(curDirIdx - 1 + dirs.length) % dirs.length]!);
      } else if (trigger.action === 'ALGS_NEXT_CASE' && curCaseIdx >= 0) {
        const next = filteredCases[(curCaseIdx + 1) % filteredCases.length];
        if (next) {
          setSelectedCase(next);
          setSelectedDir(getAllDirectionsForMode(next.mode)[0]!);
        }
      } else if (trigger.action === 'ALGS_PREV_CASE' && curCaseIdx >= 0) {
        const prev = filteredCases[(curCaseIdx - 1 + filteredCases.length) % filteredCases.length];
        if (prev) {
          setSelectedCase(prev);
          setSelectedDir(getAllDirectionsForMode(prev.mode)[0]!);
        }
      } else if (trigger.action === 'ALGS_TOGGLE_STAR') {
        void handleToggleStar(selectedCase.id, selectedDir);
      }
    });
  }, [registerGestureListener, selectedCase, selectedDir, filteredCases, handleToggleStar]);

  const titleText =
    subsetFilter === 'F2L_GROUP'
      ? 'F2L Cases'
      : subsetFilter === 'ALL'
        ? 'CFOP Cases'
        : `${subsetFilter} Cases`;

  const formatCardSec = (ms: number | undefined): string => {
    if (ms === undefined || ms >= 99_000) return '-s';
    return `${(ms / 1000).toFixed(2)}s`;
  };

  const formatCardTitle = (baseCase: CatalogCase): string => {
    if (baseCase.subset === 'PLL') {
      return baseCase.name.replace(/\s*perm$/i, '').trim();
    }
    return baseCase.name;
  };

  const renderCaseCard = (baseCase: CatalogCase) => {
    const dirs = getAllDirectionsForMode(baseCase.mode);
    const defaultDir = dirs[0]!;
    const preview = resolveDirectionalCase(baseCase, defaultDir);
    const meta = caseMetaMap.get(baseCase.id);
    const isF2lLike = baseCase.subset === 'F2L' || baseCase.subset === 'AF2L';
    const cardTitle = formatCardTitle(baseCase);

    const hasTiming = meta !== undefined && meta.totalMs < 99_000;
    const statusKind: 'learned' | 'learning' | 'nodata' =
      meta?.known
        ? 'learned'
        : (meta?.reps ?? 0) > 0 || (meta?.starredCount ?? 0) > 0
          ? 'learning'
          : 'nodata';

    const statusBadge =
      statusKind === 'learned'
        ? {
            label: 'LEARNED',
            cls: 'bg-emerald-500/18 border-emerald-500/32 text-[#BBF7D0]',
          }
        : statusKind === 'learning'
          ? {
              label: 'LEARNING',
              cls: 'bg-amber-500/20 border-amber-500/32 text-[#FDE68A]',
            }
          : {
              label: 'NO DATA',
              cls: 'bg-slate-400/12 border-transparent text-[#96A5BD]',
            };

    const fluencyPct = meta?.memScore ?? 0;
    const fluencyBadgeCls =
      fluencyPct >= 65
        ? 'bg-emerald-500/16 border-emerald-400/40 text-[#BBF7D0]'
        : fluencyPct >= 35
          ? 'bg-amber-500/16 border-amber-400/40 text-[#FDE68A]'
          : fluencyPct > 0
            ? 'bg-rose-500/16 border-rose-400/40 text-[#FECACA]'
            : 'bg-slate-300/[0.14] border-slate-300/[0.28] text-[#F8FAFC]';

    return (
      <button
        key={baseCase.id}
        type="button"
        onClick={() => {
          setSelectedCase(baseCase);
          setSelectedDir(defaultDir);
          setDataSubRoute({
            kind: 'algorithms',
            subset: subsetFilter,
            caseId: baseCase.id,
            direction: defaultDir,
          });
        }}
        className="group relative rounded-[12px] border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] hover:bg-[var(--color-card-slate-hover)] hover:border-[var(--color-card-slate-border-hover)] hover:-translate-y-0.5 active:scale-[0.99] p-2.5 sm:p-3.5 flex flex-col justify-between gap-2 text-left transition-all duration-150 cursor-pointer min-h-[132px] sm:min-h-[156px] shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)]"
      >
        {/* Top Row: Case Name + Star/Habit + Acubemy Status Pill */}
        <div className="w-full flex items-center justify-between gap-1.5 min-h-[22px]">
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="text-xs sm:text-[15px] font-bold tracking-tight text-[#F8FAFC] truncate">
              {cardTitle}
            </span>
            {(meta?.starredCount ?? 0) > 0 && (
              <Star className="h-3 w-3 shrink-0 fill-[var(--color-accent)] text-[var(--color-accent)]" />
            )}
            {(meta?.habitCount ?? 0) > 0 && (
              <AlertTriangle className="h-3 w-3 shrink-0 text-[var(--color-destructive)]" />
            )}
          </div>

          {!isF2lLike && (
            <span
              className={`hidden sm:inline-flex shrink-0 items-center rounded-full border px-2.5 py-[3px] text-[9.5px] font-semibold uppercase tracking-[0.11em] leading-none ${statusBadge.cls}`}
            >
              {statusBadge.label}
            </span>
          )}
        </div>

        {/* Mobile Compact Body (<640px): Centered Diagram + Compact Time */}
        <div className="flex sm:hidden flex-col items-center gap-1.5">
          <CaseSvgPreview
            setup={preview.previewSetup}
            size={68}
            subset={baseCase.subset}
            direction={defaultDir}
            cameraSlot={preview.previewCamera}
          />
          <span className="font-tabular text-[11px] font-semibold text-[#96A5BD]">
            {hasTiming ? formatCardSec(meta?.totalMs) : meta?.reps ? `${meta.reps}×` : '-s'}
          </span>
        </div>

        {/* Desktop / Tablet Acubemy 2-Column Card Body (>=640px) */}
        <div className="hidden sm:flex items-center gap-3 w-full">
          <div className="shrink-0">
            <CaseSvgPreview
              setup={preview.previewSetup}
              size={84}
              subset={baseCase.subset}
              direction={defaultDir}
              cameraSlot={preview.previewCamera}
            />
          </div>

          <div className="min-w-0 flex-1 flex flex-col justify-between gap-2.5">
            <div>
              <div className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#96A5BD] leading-none">
                MEDIAN
              </div>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-tabular">
                <span className="text-[14px] font-bold text-[#F3F4F6] leading-none">
                  {formatCardSec(meta?.totalMs)}
                </span>
                <span className="inline-flex items-center gap-0.5 text-[11px] text-[#64748B] leading-none">
                  <Eye className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  <span>{formatCardSec(meta?.recogMs)}</span>
                </span>
                <span className="inline-flex items-center gap-0.5 text-[11px] text-[#64748B] leading-none">
                  <Timer className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  <span>{formatCardSec(meta?.execMs)}</span>
                </span>
              </div>
            </div>

            <div className="flex items-end justify-between gap-1.5">
              <div className="min-w-0">
                <div className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#96A5BD] leading-none">
                  OCCURRENCES
                </div>
                <div className="mt-1.5 font-tabular text-[14px] font-bold text-[#F3F4F6] leading-none">
                  {meta?.reps ?? 0}
                </div>
              </div>

              {!isF2lLike && (
                <span
                  className={`shrink-0 min-w-[48px] text-center rounded-full border px-2.5 py-[2px] font-tabular text-xs font-semibold leading-snug ${fluencyBadgeCls}`}
                >
                  {fluencyPct > 0 ? `${fluencyPct}%` : '–'}
                </span>
              )}
            </div>
          </div>
        </div>
      </button>
    );
  };

  const basicF2lCases = useMemo(
    () => (subsetFilter === 'F2L_GROUP' ? filteredCases.filter((c) => c.subset === 'F2L') : []),
    [subsetFilter, filteredCases],
  );
  const advF2lCases = useMemo(
    () => (subsetFilter === 'F2L_GROUP' ? filteredCases.filter((c) => c.subset === 'AF2L') : []),
    [subsetFilter, filteredCases],
  );

  const activeSortLabel = SORT_OPTIONS.find((o) => o.id === sortBy)?.label ?? 'Name';
  const useNaturalGrid = filteredCases.length <= 100;

  return (
    <div className="w-full max-w-[1440px] mx-auto px-3 sm:px-6 xl:px-8 py-4 sm:py-6 flex-1 flex flex-col gap-4">
      {/* Row 1: Quiet Acubemy Breadcrumb (< Algorithms) */}
      <div className="flex items-center justify-between gap-2">
        {onBackToHub ? (
          <button
            type="button"
            onClick={onBackToHub}
            className="min-h-10 px-2 -ml-2 inline-flex items-center gap-1 text-sm font-medium text-[var(--color-muted-foreground)] hover:text-[#F8FAFC] cursor-pointer rounded-lg hover:bg-white/[0.04] transition-colors"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Algorithms</span>
          </button>
        ) : (
          <span className="font-tabular text-xs font-semibold uppercase tracking-[0.12em] text-[var(--color-muted-foreground)]">
            CFOP 4-Direction
          </span>
        )}

        {/* Quick Practice & Add Custom Alg CTAs */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDrillFiltered}
            aria-label="Luyện bộ lọc hiện tại"
            className="min-h-10 px-4 rounded-full bg-[var(--color-accent)] hover:bg-[#FB9B4F] active:scale-[0.98] text-[var(--color-on-accent)] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all shadow-[0_4px_14px_rgba(250,140,56,0.28)]"
          >
            <Dumbbell className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Luyện</span>
          </button>
          <button
            type="button"
            onClick={() => setCustomModalOpen(true)}
            aria-label="Thêm công thức cá nhân"
            className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-full border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] hover:bg-[var(--color-card-slate-hover)] text-[var(--color-accent)] active:scale-[0.98] cursor-pointer transition-all"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Row 2: Acubemy Editorial Title + SORT BY Custom Popover Dropdown */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-[32px] font-bold tracking-tight text-[#F8FAFC] leading-tight">
          {titleText}
        </h1>

        <div className="flex items-center gap-2">
          <span className="hidden md:inline text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--color-muted-foreground)]">
            SORT BY
          </span>

          {/* Custom Accessible Acubemy Sort Popover (zero native <select> double-arrow glitches) */}
          <div ref={sortWrapRef} className="relative">
            <button
              type="button"
              aria-label="Sắp xếp công thức"
              aria-haspopup="listbox"
              aria-expanded={sortMenuOpen}
              onClick={() => setSortMenuOpen((v) => !v)}
              className="h-10 sm:h-11 min-w-[126px] sm:min-w-[144px] px-3.5 rounded-xl border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] hover:bg-[var(--color-card-slate-hover)] text-xs sm:text-sm font-medium text-[#E4E9F4] inline-flex items-center justify-between gap-2.5 cursor-pointer transition-colors"
            >
              <span className="truncate">{activeSortLabel}</span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[#96A5BD] transition-transform duration-150 ${
                  sortMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {sortMenuOpen && (
              <div
                role="listbox"
                aria-label="Tùy chọn sắp xếp"
                className="absolute right-0 mt-1.5 w-48 rounded-xl border border-[var(--color-card-slate-border)] bg-[#1A212B] p-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.55)] z-40"
              >
                {SORT_OPTIONS.map((opt) => {
                  const selected = sortBy === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        setSortBy(opt.id);
                        setSortMenuOpen(false);
                      }}
                      className={`w-full min-h-10 px-3 rounded-lg text-left text-xs sm:text-sm font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        selected
                          ? 'bg-[var(--color-accent)]/15 text-[var(--color-accent)]'
                          : 'text-[#E4E9F4] hover:bg-white/[0.05]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSortDesc((v) => !v)}
            aria-label="Đảo chiều sắp xếp"
            className="h-10 w-10 sm:h-11 sm:w-11 inline-flex items-center justify-center rounded-xl border border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] hover:bg-[var(--color-card-slate-hover)] text-[#CBD5E1] hover:text-[#F8FAFC] cursor-pointer transition-colors"
          >
            <ArrowDownUp className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Row 3: Acubemy FILTERS Pill + Quiet Subset Chips + Compact Search */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar min-w-0">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className={`h-10 px-4 rounded-full border font-tabular text-[11px] font-semibold uppercase tracking-[0.1em] inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
              filtersOpen || groupFilter !== 'ALL' || masteryFilter !== 'all'
                ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)]'
                : 'border-[var(--color-card-slate-border)] bg-[var(--color-card-slate)] hover:bg-[var(--color-card-slate-hover)] text-[#E4E9F4]'
            }`}
          >
            <span>FILTERS</span>
            {filtersOpen ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <span className="h-5 w-px bg-white/[0.08] shrink-0 hidden sm:inline-block" aria-hidden="true" />

          {SUBSET_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubsetFilter(tab.id);
                setGroupFilter('ALL');
                setDataSubRoute({ kind: 'algorithms', subset: tab.id }, { replaceUrl: true });
              }}
              className={`h-10 px-3.5 rounded-full text-xs font-medium shrink-0 border transition-colors cursor-pointer ${
                subsetFilter === tab.id
                  ? 'border-[var(--color-accent)]/65 bg-[var(--color-accent)]/14 text-[var(--color-accent)] font-semibold'
                  : 'border-white/[0.06] bg-[var(--color-surface)]/70 hover:bg-[var(--color-surface-elevated)] text-[var(--color-muted-foreground)] hover:text-[#E6E8EA]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-60 shrink-0">
          <Search
            className="h-3.5 w-3.5 text-[var(--color-muted-foreground)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm case, nhóm, alg..."
            aria-label="Tìm công thức CFOP"
            className="w-full h-10 rounded-full border border-white/[0.08] bg-[var(--color-surface)] pl-9 pr-3.5 text-xs sm:text-sm text-[var(--color-foreground)] placeholder:text-[var(--color-muted-foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
          />
        </div>
      </div>

      {/* Expandable Group Progress & Mastery Filter Chips (Img 19 & 35!) */}
      {filtersOpen && (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 space-y-3">
          {/* Shape/Group pills */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setGroupFilter('ALL')}
              className={`min-h-11 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-2 cursor-pointer ${
                groupFilter === 'ALL'
                  ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-foreground)]'
                  : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
              }`}
            >
              <span className="h-3.5 w-3.5 rounded-xs bg-[var(--color-optimal)] border border-[#FACC15]" />
              <span>Tất cả</span>
              <span className="font-mono-tabular text-[11px] opacity-75">
                {subsetCases.filter((c) => caseMetaMap.get(c.id)?.known).length}/{subsetCases.length}
              </span>
            </button>

            {groupCounters.slice(0, 24).map((g) => {
              const statusColor =
                g.known === g.total && g.total > 0
                  ? 'bg-[#1ABE57]'
                  : g.known > 0
                    ? 'bg-[#F2CC44]'
                    : 'bg-[#EB4747]';
              return (
                <button
                  key={g.name}
                  type="button"
                  onClick={() => setGroupFilter(groupFilter === g.name ? 'ALL' : g.name)}
                  className={`min-h-11 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-2 cursor-pointer ${
                    groupFilter === g.name
                      ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-foreground)]'
                      : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                  }`}
                >
                  <span className={`h-3.5 w-3.5 rounded-xs ${statusColor} border border-[#FACC15]/70`} />
                  <span>{g.name}</span>
                  <span className="font-mono-tabular text-[11px] opacity-75">
                    {g.known}/{g.total}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Mastery Status Filter Row */}
          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--color-border)]/70">
            {(
              [
                ['all', 'Tất cả', 'bg-[#1ABE57]'],
                ['known', 'Đã học', 'bg-[#F2CC44]'],
                ['unknown', 'Chưa học', 'bg-[#EB4747]'],
                ['starred', 'Đã gắn sao *', 'bg-[#FA8C38]'],
                ['habit', 'Lỗi quán tính', 'bg-[#E55656]'],
              ] as const
            ).map(([id, label, dotCls]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMasteryFilter(id)}
                className={`min-h-11 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-2 cursor-pointer ${
                  masteryFilter === id
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-foreground)]'
                    : 'border-[var(--color-border)] bg-[var(--color-background)] text-[var(--color-muted-foreground)]'
                }`}
              >
                <span className={`h-3 w-3 rounded-xs ${dotCls}`} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Case Visual Grid */}
      {loading ? (
        <div className="py-16 text-center text-xs text-[var(--color-muted-foreground)]">
          Đang tải thư viện 1.040+ công thức CFOP 4 hướng...
        </div>
      ) : filteredCases.length === 0 ? (
        <div className="py-16 text-center text-xs text-[var(--color-muted-foreground)]">
          Không tìm thấy công thức phù hợp bộ lọc.
        </div>
      ) : subsetFilter === 'F2L_GROUP' ? (
        /* Collapsible Basic F2L (41) + Advanced F2L (40) Sections (Img 30–31!) */
        <div className="space-y-4">
          {basicF2lCases.length > 0 && (
            <section className="space-y-2.5">
              <button
                type="button"
                onClick={() => setBasicF2lOpen((v) => !v)}
                className="min-h-11 inline-flex items-center gap-2 text-base font-semibold cursor-pointer"
              >
                {basicF2lOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                <span>Basic F2L ({basicF2lCases.length})</span>
              </button>
              {basicF2lOpen && (
                <div className="grid grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3">
                  {basicF2lCases.map(renderCaseCard)}
                </div>
              )}
            </section>
          )}

          {advF2lCases.length > 0 && (
            <section className="space-y-2.5">
              <button
                type="button"
                onClick={() => setAdvF2lOpen((v) => !v)}
                className="min-h-11 inline-flex items-center gap-2 text-base font-semibold cursor-pointer"
              >
                {advF2lOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                <span>Advanced F2L ({advF2lCases.length})</span>
              </button>
              {advF2lOpen && (
                <div className="grid grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3">
                  {advF2lCases.map(renderCaseCard)}
                </div>
              )}
            </section>
          )}
        </div>
      ) : useNaturalGrid ? (
        /* Direct Page-Flow Responsive Grid for OLL (57), PLL (21), COLL (40), WV (27) — zero nested scrollbox! */
        <div className="grid grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3 pb-4">
          {filteredCases.map(renderCaseCard)}
        </div>
      ) : (
        /* Virtualized Responsive Grid for massive sets (ZBLL 472, OLLCP 342, ALL 1,054) */
        <div
          ref={listParentRef}
          className="flex-1 min-h-[60dvh] max-h-[76dvh] overflow-y-auto pr-0.5"
        >
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {rowVirtualizer.getVirtualItems().map((vRow) => {
              const rowItems = virtualRows[vRow.index] ?? [];
              return (
                <div
                  key={vRow.index}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${vRow.start}px)`,
                    gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                  }}
                  className="grid gap-2.5 pb-2.5"
                >
                  {rowItems.map(renderCaseCard)}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <CaseDetailSheet
        baseCase={selectedCase}
        activeDirection={selectedDir}
        onChangeDirection={(nextDir) => {
          setSelectedDir(nextDir);
          if (selectedCase) {
            setDataSubRoute(
              {
                kind: 'algorithms',
                subset: subsetFilter,
                caseId: selectedCase.id,
                direction: nextDir,
              },
              { replaceUrl: true },
            );
          }
        }}
        prefsMap={prefsMap}
        srsMap={srsMap}
        onClose={() => {
          setSelectedCase(null);
          setDataSubRoute({ kind: 'algorithms', subset: subsetFilter });
        }}
        onToggleStar={handleToggleStar}
        onStarAll4={handleStarAll4}
        onSelectVariant={handleSelectVariant}
        onAddCustomVariant={handleAddCustomVariant}
        onPracticeDirection={handlePracticeDirection}
        onProgressReset={reloadData}
      />

      <CustomAlgModal
        open={customModalOpen}
        onClose={() => setCustomModalOpen(false)}
        onSaveCases={handleSaveCustomCases}
      />
    </div>
  );
}
