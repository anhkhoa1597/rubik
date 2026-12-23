import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Lightbulb, LineChart } from 'lucide-react';
import { loadAllSubsets, type CatalogCase, type CfopSubset } from '../../modules/alg-catalog';
import { inferSubsetRouteFromCaseId } from '../../modules/router/appRouter';
import {
  type AlgPreferenceRecord,
  type SrsCardRecord,
  type TrainerDb,
} from '../../modules/storage-backup';
import { useAppStore } from '../../stores/useAppStore';
import { AlgorithmsPage, type SubsetFilter } from '../algorithms/AlgorithmsPage';
import { CaseSvgPreview } from '../algorithms/CaseSvgPreview';
import { HistoryView } from './HistoryView';
import { InsightsView } from './InsightsView';

interface HubCacheSnapshot {
  fingerprint: string;
  cases: CatalogCase[];
  prefs: AlgPreferenceRecord[];
  srsCards: SrsCardRecord[];
}

// Built-in catalog is immutable JSON; cache once across Hub mounts.
let cachedBuiltInCatalog: CatalogCase[] | null = null;
const hubSnapshotCache = new WeakMap<TrainerDb, HubCacheSnapshot>();

function computeHubFingerprint(
  customCount: number,
  prefs: readonly AlgPreferenceRecord[],
  srsCards: readonly SrsCardRecord[],
): string {
  let prefStamp = 0;
  let starredCount = 0;
  for (const p of prefs) {
    if (p.starred) starredCount += 1;
    if (p.updatedAt > prefStamp) prefStamp = p.updatedAt;
  }
  let srsStamp = 0;
  let learnedSrs = 0;
  for (const c of srsCards) {
    if (c.stage === 'review' || c.reps >= 2) learnedSrs += 1;
    if (c.updatedAt > srsStamp) srsStamp = c.updatedAt;
  }
  return `${customCount}:${prefs.length}:${starredCount}:${prefStamp}:${srsCards.length}:${learnedSrs}:${srsStamp}`;
}

interface HubAlgRow {
  id: 'F2L_GROUP' | CfopSubset;
  previewSubset: CfopSubset;
  title: string;
  subtitle: string;
  sampleSetup: string;
  totalCases: number;
  learnedCount: number;
}

function inferSubsetFromCaseId(
  caseId: string,
  coreCases: readonly CatalogCase[],
): SubsetFilter {
  const matched = coreCases.find((c) => c.id === caseId);
  if (matched) {
    return matched.subset === 'F2L' || matched.subset === 'AF2L' ? 'F2L_GROUP' : matched.subset;
  }
  return inferSubsetRouteFromCaseId(caseId);
}

export function DataPage() {
  const db = useAppStore((s) => s.db);
  const coreCases = useAppStore((s) => s.coreCases);
  const subView = useAppStore((s) => s.dataSubRoute);
  const setSubView = useAppStore((s) => s.setDataSubRoute);
  const pendingAlgorithmTarget = useAppStore((s) => s.pendingAlgorithmTarget);
  const registerBackHandler = useAppStore((s) => s.registerBackHandler);
  const initialSnapshot = hubSnapshotCache.get(db);
  const [cases, setCases] = useState<CatalogCase[]>(() => initialSnapshot?.cases ?? []);
  const [prefs, setPrefs] = useState<AlgPreferenceRecord[]>(() => initialSnapshot?.prefs ?? []);
  const [srsCards, setSrsCards] = useState<SrsCardRecord[]>(() => initialSnapshot?.srsCards ?? []);

  // Deep-link from SolveAnalysisDrawer / HabitBanner case pills straight into the target subset & case!
  useEffect(() => {
    if (!pendingAlgorithmTarget) return;
    if (
      subView.kind === 'algorithms' &&
      subView.caseId === pendingAlgorithmTarget.caseId &&
      subView.direction === pendingAlgorithmTarget.direction
    ) {
      return;
    }
    const subset = inferSubsetFromCaseId(pendingAlgorithmTarget.caseId, coreCases);
    setSubView(
      {
        kind: 'algorithms',
        subset,
        caseId: pendingAlgorithmTarget.caseId,
        direction: pendingAlgorithmTarget.direction,
      },
      { replaceUrl: true },
    );
  }, [pendingAlgorithmTarget, coreCases, subView, setSubView]);

  // Fixed [L4] back handler: return from History / Insights / Algorithms list back to Data & Algs Hub
  useEffect(() => {
    return registerBackHandler(() => {
      if (subView.kind !== 'hub') {
        setSubView({ kind: 'hub' });
        return true;
      }
      return false;
    });
  }, [registerBackHandler, subView.kind, setSubView]);

  useEffect(() => {
    if (subView.kind !== 'hub') return;
    let active = true;

    const loadBuiltIn = cachedBuiltInCatalog
      ? Promise.resolve(cachedBuiltInCatalog)
      : loadAllSubsets().then((all) => {
          cachedBuiltInCatalog = all;
          return all;
        });

    void Promise.all([
      loadBuiltIn,
      db.customCases.toArray(),
      db.algPreferences.toArray(),
      db.srsCards.toArray(),
    ]).then(([builtIn, customRecs, prefList, srsList]) => {
      if (!active) return;
      const fingerprint = computeHubFingerprint(customRecs.length, prefList, srsList);
      const prev = hubSnapshotCache.get(db);
      if (prev && prev.fingerprint === fingerprint && cases.length > 0) {
        return;
      }
      const customCatalog: CatalogCase[] = customRecs.map((c) => ({
        id: c.id,
        subset: 'CUSTOM',
        group: c.group,
        name: c.name,
        mode: c.mode,
        baseAlg: c.baseAlg,
        variants: [{ moves: c.baseAlg, usagePct: null, usageSource: 'custom' }],
      }));
      const combined = [...builtIn, ...customCatalog];
      hubSnapshotCache.set(db, {
        fingerprint,
        cases: combined,
        prefs: prefList,
        srsCards: srsList,
      });
      setCases(combined);
      setPrefs(prefList);
      setSrsCards(srsList);
    });

    return () => {
      active = false;
    };
  }, [db, subView.kind, cases.length]);

  const algRows = useMemo<HubAlgRow[]>(() => {
    const knownCaseIds = new Set<string>();
    for (const p of prefs) {
      if (p.starred) knownCaseIds.add(p.caseId);
    }
    for (const c of srsCards) {
      if (c.stage === 'review' || c.reps >= 2) knownCaseIds.add(c.caseId);
    }

    const countSet = (subsets: CfopSubset[]) => {
      const list = cases.filter((c) => subsets.includes(c.subset));
      const learned = list.filter((c) => knownCaseIds.has(c.id)).length;
      return { total: list.length, learned };
    };

    const oll = countSet(['OLL']);
    const pll = countSet(['PLL']);
    const f2l = countSet(['F2L', 'AF2L']);
    const coll = countSet(['COLL']);
    const wv = countSet(['WV']);
    const zbll = countSet(['ZBLL']);
    const ollcp = countSet(['OLLCP']);
    const custom = countSet(['CUSTOM']);

    return [
      {
        id: 'OLL',
        previewSubset: 'OLL',
        title: 'OLL',
        subtitle: `${oll.learned}/${oll.total || 57} đã học · 4 góc`,
        sampleSetup: "R U2 R2 F R F' U2 R' F R F'",
        totalCases: oll.total || 57,
        learnedCount: oll.learned,
      },
      {
        id: 'PLL',
        previewSubset: 'PLL',
        title: 'PLL',
        subtitle: `${pll.learned}/${pll.total || 21} đã học · 4 góc`,
        sampleSetup: "F R U' R' U' R U R' F' R U R' U' R' F R F'",
        totalCases: pll.total || 21,
        learnedCount: pll.learned,
      },
      {
        id: 'F2L_GROUP',
        previewSubset: 'F2L',
        title: 'F2L',
        subtitle: `${f2l.total || 95} cases · 41 Basic + 54 AF2L`,
        sampleSetup: "R U R' U'",
        totalCases: f2l.total || 95,
        learnedCount: f2l.learned,
      },
      {
        id: 'COLL',
        previewSubset: 'COLL',
        title: 'COLL',
        subtitle: `${coll.learned}/${coll.total || 40} đã học · 4 góc`,
        sampleSetup: "R U2 R' U' R U' R'",
        totalCases: coll.total || 40,
        learnedCount: coll.learned,
      },
      {
        id: 'WV',
        previewSubset: 'WV',
        title: 'Winter Variation (WV)',
        subtitle: `${wv.learned}/${wv.total || 27} đã học · 4 góc`,
        sampleSetup: "R U2 R' U' R U R'",
        totalCases: wv.total || 27,
        learnedCount: wv.learned,
      },
      {
        id: 'ZBLL',
        previewSubset: 'ZBLL',
        title: 'ZBLL',
        subtitle: `${zbll.learned}/${zbll.total || 472} đã học · 4 góc`,
        sampleSetup: "R U R' U' R' F R2 U' R' U' R U R' F'",
        totalCases: zbll.total || 472,
        learnedCount: zbll.learned,
      },
      {
        id: 'OLLCP',
        previewSubset: 'OLLCP',
        title: 'OLLCP',
        subtitle: `${ollcp.learned}/${ollcp.total || 342} đã học · 4 góc`,
        sampleSetup: "F R U R' U' F'",
        totalCases: ollcp.total || 342,
        learnedCount: ollcp.learned,
      },
      {
        id: 'CUSTOM',
        previewSubset: 'CUSTOM',
        title: 'Công thức cá nhân (Custom)',
        subtitle: `${custom.total} case tự thêm · tự mở rộng 4 hướng`,
        sampleSetup: "R U R' U'",
        totalCases: custom.total,
        learnedCount: custom.learned,
      },
    ];
  }, [cases, prefs, srsCards]);

  if (subView.kind === 'history') {
    return <HistoryView onBack={() => setSubView({ kind: 'hub' })} />;
  }
  if (subView.kind === 'insights') {
    return <InsightsView onBack={() => setSubView({ kind: 'hub' })} />;
  }
  if (subView.kind === 'algorithms') {
    return (
      <AlgorithmsPage
        initialSubset={subView.subset}
        onBackToHub={() => setSubView({ kind: 'hub' })}
      />
    );
  }

  return (
    <div className="w-full max-w-[960px] mx-auto px-4 sm:px-6 py-5 sm:py-8 flex flex-col gap-7">
      {/* Compact Top Statistics Strip: History & Insights */}
      <div className="grid grid-cols-2 gap-3.5">
        <button
          type="button"
          onClick={() => setSubView({ kind: 'history' })}
          className="group rounded-xl border border-white/[0.07] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] hover:border-white/[0.14] hover:-translate-y-0.5 active:scale-[0.99] p-3.5 sm:p-4 text-left flex items-center justify-between gap-3 transition-all cursor-pointer shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-lg bg-[#16202C] border border-[#2A80CB]/25 text-[var(--color-ble)] inline-flex items-center justify-center shrink-0">
              <LineChart className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-bold text-[#F8FAFC] truncate">History</p>
              <p className="text-xs text-[var(--color-muted-foreground)] truncate mt-0.5">
                Lịch sử giải, biểu đồ AO5–AO100
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-[var(--color-muted-foreground)] group-hover:text-[#F8FAFC] group-hover:translate-x-0.5 transition-all shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => setSubView({ kind: 'insights' })}
          className="group rounded-xl border border-white/[0.07] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] hover:border-white/[0.14] hover:-translate-y-0.5 active:scale-[0.99] p-3.5 sm:p-4 text-left flex items-center justify-between gap-3 transition-all cursor-pointer shadow-[var(--shadow-card)]"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-lg bg-[#16202C] border border-[#2A80CB]/25 text-[var(--color-ble)] inline-flex items-center justify-center shrink-0">
              <Lightbulb className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-bold text-[#F8FAFC] truncate">Insights</p>
              <p className="text-xs text-[var(--color-muted-foreground)] truncate mt-0.5">
                Phân tích TPS, CFOP splits &amp; điểm yếu
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-[var(--color-muted-foreground)] group-hover:text-[#F8FAFC] group-hover:translate-x-0.5 transition-all shrink-0" />
        </button>
      </div>

      {/* Main Algorithms Showcase (Exact Acubemy /statistics/algorithms Layout) */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-2">
          <h1 className="text-2xl sm:text-[32px] font-bold tracking-tight text-[#F8FAFC] leading-none">
            Algorithms
          </h1>
          <button
            type="button"
            onClick={() => setSubView({ kind: 'algorithms', subset: 'ALL' })}
            className="min-h-10 px-3 rounded-full text-xs sm:text-sm font-medium text-[var(--color-muted-foreground)] hover:text-[var(--color-accent)] hover:bg-[var(--color-surface)] transition-colors cursor-pointer font-tabular"
          >
            Xem tất cả ({cases.length || 1054})
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {algRows.map((row) => {
            const pct =
              row.totalCases > 0 ? Math.round((row.learnedCount / row.totalCases) * 100) : 0;
            const isF2lGroup = row.id === 'F2L_GROUP';
            const isCustom = row.id === 'CUSTOM';
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => setSubView({ kind: 'algorithms', subset: row.id })}
                className="group w-full min-h-[116px] sm:min-h-[132px] rounded-xl border border-white/[0.07] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] hover:border-white/[0.15] hover:-translate-y-0.5 active:scale-[0.99] p-4 flex items-center gap-4 text-left transition-all cursor-pointer shadow-[var(--shadow-card)]"
              >
                <div className="h-[80px] w-[80px] sm:h-[96px] sm:w-[96px] rounded-lg bg-[#121518] border border-white/[0.05] flex items-center justify-center shrink-0 p-2">
                  <CaseSvgPreview
                    setup={row.sampleSetup}
                    size={76}
                    subset={row.previewSubset}
                  />
                </div>

                <div className="min-w-0 flex-1 flex flex-col justify-center gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg sm:text-[21px] font-bold tracking-tight text-[#F8FAFC] truncate leading-tight">
                      {row.title}
                    </h2>
                    <ChevronRight className="h-4 w-4 text-[var(--color-muted-foreground)] shrink-0 sm:hidden" />
                  </div>

                  {isCustom ? (
                    <p className="text-xs sm:text-sm text-[var(--color-muted-foreground)]">
                      {row.subtitle}
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs sm:text-sm text-[var(--color-muted-foreground)] font-tabular">
                        <span className="truncate">
                          {isF2lGroup && row.learnedCount === 0
                            ? `${row.totalCases} cases`
                            : `${row.learnedCount} / ${row.totalCases} đã học`}
                        </span>
                        {!(isF2lGroup && row.learnedCount === 0) && (
                          <span className="shrink-0 font-medium">{pct}%</span>
                        )}
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#26292B] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#2A80CB] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
