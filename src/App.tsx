import { Suspense, lazy, useEffect } from 'react';
import {
  GraduationCap,
  LineChart,
  Play,
  Settings,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { CubeConnectionPill } from './components/CubeConnectionPill';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PlaygroundPage } from './features/playground/PlaygroundPage';
import { useTrainingStore } from './features/training/useTrainingStore';
import { useWakeLock } from './hooks/useWakeLock';
import {
  getDocumentTitleForLocation,
  readInitialAppLocation,
  syncBrowserUrl,
} from './modules/router/appRouter';
import { useAppStore, type AppRoute } from './stores/useAppStore';

// Code-split secondary pages & on-demand modals to keep the initial Playground bundle lean
const TrainingPage = lazy(() =>
  import('./features/training/TrainingPage').then((m) => ({ default: m.TrainingPage })),
);
const DataPage = lazy(() =>
  import('./features/data/DataPage').then((m) => ({ default: m.DataPage })),
);
const SettingsPage = lazy(() =>
  import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const MacPromptModal = lazy(() =>
  import('./components/MacPromptModal').then((m) => ({ default: m.MacPromptModal })),
);
const SyncCubeModal = lazy(() =>
  import('./components/SyncCubeModal').then((m) => ({ default: m.SyncCubeModal })),
);
const SmartCubeTesterModal = lazy(() =>
  import('./components/SmartCubeTesterModal').then((m) => ({ default: m.SmartCubeTesterModal })),
);
const SessionsSheet = lazy(() =>
  import('./features/playground/SessionsSheet').then((m) => ({ default: m.SessionsSheet })),
);

function RouteLoadingFallback() {
  return (
    <div
      className="flex-1 flex items-center justify-center p-8"
      role="status"
      aria-label="Đang tải màn hình"
    >
      <div className="h-7 w-7 rounded-full border-2 border-[var(--color-border-strong)] border-t-[var(--color-accent)] animate-spin" />
    </div>
  );
}

const BRAND_COS30 = Math.cos(Math.PI / 6);
const BRAND_CX = 18;
const BRAND_CY = 18;
const BRAND_R = 14.5;

const BRAND_V_CENTER: readonly [number, number] = [BRAND_CX, BRAND_CY];
const BRAND_V_TOP: readonly [number, number] = [BRAND_CX, BRAND_CY - BRAND_R];
const BRAND_V_TR: readonly [number, number] = [BRAND_CX + BRAND_R * BRAND_COS30, BRAND_CY - BRAND_R * 0.5];
const BRAND_V_TL: readonly [number, number] = [BRAND_CX - BRAND_R * BRAND_COS30, BRAND_CY - BRAND_R * 0.5];
const BRAND_V_BR: readonly [number, number] = [BRAND_CX + BRAND_R * BRAND_COS30, BRAND_CY + BRAND_R * 0.5];
const BRAND_V_BL: readonly [number, number] = [BRAND_CX - BRAND_R * BRAND_COS30, BRAND_CY + BRAND_R * 0.5];
const BRAND_V_BOT: readonly [number, number] = [BRAND_CX, BRAND_CY + BRAND_R];

const BRAND_CUBE_FACES: readonly {
  pts: readonly [
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
    readonly [number, number],
  ];
  fill: string;
}[] = [
  // Exact WCA standard UFR solved orientation: White Top, Green Front-Left, Red Front-Right
  { pts: [BRAND_V_TOP, BRAND_V_TR, BRAND_V_CENTER, BRAND_V_TL], fill: 'url(#brandWhite)' },
  { pts: [BRAND_V_TL, BRAND_V_CENTER, BRAND_V_BOT, BRAND_V_BL], fill: 'url(#brandGreen)' },
  { pts: [BRAND_V_CENTER, BRAND_V_TR, BRAND_V_BR, BRAND_V_BOT], fill: 'url(#brandRed)' },
];

function brandBilerp(
  p00: readonly [number, number],
  p10: readonly [number, number],
  p11: readonly [number, number],
  p01: readonly [number, number],
  u: number,
  v: number,
): [number, number] {
  const tx = p00[0] + (p10[0] - p00[0]) * u;
  const ty = p00[1] + (p10[1] - p00[1]) * u;
  const bx = p01[0] + (p11[0] - p01[0]) * u;
  const by = p01[1] + (p11[1] - p01[1]) * u;
  return [tx + (bx - tx) * v, ty + (by - ty) * v];
}

function brandRoundedPath(pts: readonly (readonly [number, number])[], ratio = 0.24): string {
  const n = pts.length;
  const cmds: string[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]!;
    const curr = pts[i]!;
    const next = pts[(i + 1) % n]!;
    const inX = curr[0] + (prev[0] - curr[0]) * ratio;
    const inY = curr[1] + (prev[1] - curr[1]) * ratio;
    const outX = curr[0] + (next[0] - curr[0]) * ratio;
    const outY = curr[1] + (next[1] - curr[1]) * ratio;
    cmds.push(i === 0 ? `M ${inX.toFixed(2)} ${inY.toFixed(2)}` : `L ${inX.toFixed(2)} ${inY.toFixed(2)}`);
    cmds.push(`Q ${curr[0].toFixed(2)} ${curr[1].toFixed(2)} ${outX.toFixed(2)} ${outY.toFixed(2)}`);
  }
  cmds.push('Z');
  return cmds.join(' ');
}

const BRAND_BODY_PATH = brandRoundedPath(
  [BRAND_V_TOP, BRAND_V_TR, BRAND_V_BR, BRAND_V_BOT, BRAND_V_BL, BRAND_V_TL].map(([x, y]) => [
    BRAND_CX + (x - BRAND_CX) * 1.05,
    BRAND_CY + (y - BRAND_CY) * 1.05,
  ]),
  0.1,
);

const BRAND_TILE_PATHS = BRAND_CUBE_FACES.flatMap((face, fIdx) => {
  const [p00, p10, p11, p01] = face.pts;
  const gap = 0.072;
  const out: { key: string; d: string; fill: string }[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const u0 = (c + gap) / 3;
      const u1 = (c + 1 - gap) / 3;
      const v0 = (r + gap) / 3;
      const v1 = (r + 1 - gap) / 3;
      const quad = [
        brandBilerp(p00, p10, p11, p01, u0, v0),
        brandBilerp(p00, p10, p11, p01, u1, v0),
        brandBilerp(p00, p10, p11, p01, u1, v1),
        brandBilerp(p00, p10, p11, p01, u0, v1),
      ];
      out.push({ key: `${fIdx}-${r}-${c}`, d: brandRoundedPath(quad, 0.24), fill: face.fill });
    }
  }
  return out;
});

function BrandCubeLogo() {
  return (
    <svg width="34" height="34" viewBox="0 0 36 36" className="shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id="brandWhite" x1="20%" y1="0%" x2="80%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E4EAF2" />
        </linearGradient>
        <linearGradient id="brandGreen" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#2CE074" />
          <stop offset="100%" stopColor="#15B554" />
        </linearGradient>
        <linearGradient id="brandRed" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FA4D4D" />
          <stop offset="100%" stopColor="#D62828" />
        </linearGradient>
      </defs>
      <path d={BRAND_BODY_PATH} fill="#0C0E12" stroke="rgba(255,255,255,0.08)" strokeWidth="0.4" />
      {BRAND_TILE_PATHS.map((t) => (
        <path key={t.key} d={t.d} fill={t.fill} />
      ))}
    </svg>
  );
}

const NAV_ITEMS: readonly {
  id: AppRoute;
  label: string;
  mobileLabel: string;
  icon: typeof Play;
}[] = [
  { id: 'playground', label: 'Playground', mobileLabel: 'Play', icon: Play },
  { id: 'training', label: 'Training', mobileLabel: 'Train', icon: GraduationCap },
  { id: 'algorithms', label: 'Data & Algs', mobileLabel: 'Data', icon: LineChart },
  { id: 'settings', label: 'Cài đặt', mobileLabel: 'Cài đặt', icon: Settings },
];

export function App() {
  const {
    route,
    initialized,
    connectionStatus,
    timerPhase,
    habitQueueCount,
    toast,
    hasMacPrompt,
    syncModalOpen,
    testerModalOpen,
    sessionsSheetOpen,
    init,
    setRoute,
    syncFromBrowserLocation,
  } = useAppStore(
    useShallow((s) => ({
      route: s.route,
      initialized: s.initialized,
      connectionStatus: s.connectionStatus,
      timerPhase: s.timerPhase,
      habitQueueCount: s.habitQueueCount,
      toast: s.toast,
      hasMacPrompt: s.macPrompt !== null,
      syncModalOpen: s.syncModalOpen,
      testerModalOpen: s.testerModalOpen,
      sessionsSheetOpen: s.sessionsSheetOpen,
      init: s.init,
      setRoute: s.setRoute,
      syncFromBrowserLocation: s.syncFromBrowserLocation,
    })),
  );
  const trainingSessionActive = useTrainingStore((s) => s.sessionActive);

  // Keep mobile screen awake while GAN i4 is connected or during active hands-free solving/drilling
  useWakeLock(
    connectionStatus === 'connected' ||
      timerPhase === 'solving' ||
      timerPhase === 'inspection' ||
      trainingSessionActive,
  );

  useEffect(() => {
    if (!initialized) {
      void init();
    }
  }, [initialized, init]);

  // Keep browser URL & document title aligned on initial mount and sync browser/mobile Back (`popstate`)
  useEffect(() => {
    const initial = readInitialAppLocation();
    if (typeof window !== 'undefined' && window.location.pathname === '/') {
      syncBrowserUrl(initial, 'replace');
    } else if (typeof document !== 'undefined') {
      document.title = getDocumentTitleForLocation(initial);
    }
    const onPopState = () => {
      syncFromBrowserLocation();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, [syncFromBrowserLocation]);

  const isImmersive =
    route === 'playground' && (timerPhase === 'solving' || timerPhase === 'inspection');
  const hideMobileTopBar = route === 'playground';
  const isPlayground = route === 'playground';

  return (
    <div
      className={`${
        isPlayground ? 'h-dvh overflow-hidden' : 'min-h-dvh'
      } flex flex-col bg-[var(--color-background)] text-[var(--color-foreground)]`}
    >
      {/* Top Bar (Desktop seamless Acubemy header; Mobile hidden on Playground because Playground has its floating pill bar) */}
      <header
        className={`sticky top-0 z-30 border-b border-[var(--color-border)] sm:border-b-0 bg-[var(--color-background)]/92 backdrop-blur-sm transition-opacity duration-200 ${
          hideMobileTopBar ? 'hidden sm:block' : 'block'
        } ${isImmersive ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
      >
        <div className="w-full max-w-[1640px] mx-auto h-14 sm:h-[68px] px-3 sm:px-7 xl:px-10 flex items-center justify-between sm:grid sm:grid-cols-[1fr_auto_1fr] gap-4">
          {/* Minimalist Acubemy-inspired Cube Brand Mark */}
          <button
            type="button"
            onClick={() => setRoute('playground')}
            className="min-h-11 justify-self-start flex items-center gap-2.5 text-left cursor-pointer rounded-xl px-1.5 -ml-1.5 hover:bg-white/[0.03] transition-colors"
          >
            <BrandCubeLogo />
            <div className="flex flex-col">
              <span className="font-bold text-[15px] sm:text-base tracking-tight leading-tight text-[#F8FAFC]">
                CFOP Trainer
              </span>
              <span className="hidden sm:block text-[10.5px] font-medium text-[var(--color-muted-foreground)] leading-tight mt-0.5">
                GAN i4 · 4-Direction
              </span>
            </div>
          </button>

          {/* Desktop Navigation — strictly dead-center aligned over Playground stage */}
          <nav className="hidden sm:flex justify-self-center items-center gap-1.5" aria-label="Điều hướng chính">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoute(item.id)}
                  className={`min-h-10 px-4 lg:px-5 rounded-full inline-flex items-center gap-2 text-sm lg:text-[15px] tracking-[0.1px] border transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--color-surface)] border-white/[0.08] text-[#F1F5F9] font-medium shadow-[0_2px_10px_rgba(0,0,0,0.22)]'
                      : 'border-transparent text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)] hover:bg-white/[0.03]'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.id === 'training' && habitQueueCount > 0 && (
                    <span className="rounded-full bg-[var(--color-accent)] text-[var(--color-on-accent)] font-tabular text-[10.5px] font-bold px-1.5 py-0.5 leading-none">
                      {habitQueueCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* GAN i4 Connect / Battery Dropdown Pill */}
          <div className="justify-self-end flex items-center gap-2">
            <CubeConnectionPill />
          </div>
        </div>
      </header>

      {/* Main Content (Route-level ErrorBoundary + Lazy Code-Splitting) */}
      <main
        className={`flex-1 flex flex-col ${
          isPlayground
            ? `min-h-0 overflow-hidden ${
                isImmersive ? 'pb-0' : 'pb-[calc(66px+env(safe-area-inset-bottom))] sm:pb-0'
              }`
            : isImmersive
              ? 'pb-4'
              : 'pb-20 sm:pb-4'
        }`}
      >
        <ErrorBoundary
          key={route}
          title="Màn hình này gặp sự cố tạm thời"
          onReset={() => setRoute(route, { replaceUrl: true })}
        >
          <Suspense fallback={<RouteLoadingFallback />}>
            {route === 'playground' && <PlaygroundPage />}
            {route === 'training' && <TrainingPage />}
            {route === 'algorithms' && <DataPage />}
            {route === 'settings' && <SettingsPage />}
          </Suspense>
        </ErrorBoundary>
      </main>

      {/* Mobile Fixed 4-Tab Bottom Navigation (Acubemy Circular Active Style) */}
      <nav
        aria-label="Điều hướng di động"
        className={`sm:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--color-border)] bg-[var(--color-background)]/95 backdrop-blur-md transition-opacity duration-200 ${
          isImmersive ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="grid grid-cols-4 h-[66px] px-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setRoute(item.id)}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className="group relative flex flex-col items-center justify-center min-h-11 cursor-pointer transition-colors focus:outline-none"
              >
                <span
                  className={`relative h-11 w-11 rounded-full inline-flex items-center justify-center transition-colors group-focus-visible:ring-2 group-focus-visible:ring-[var(--color-accent)] ${
                    active
                      ? 'bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-[var(--color-accent)]'
                      : 'text-[var(--color-disabled)] hover:text-[var(--color-muted-foreground)]'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {item.id === 'training' && habitQueueCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-[var(--color-accent)] text-[var(--color-on-accent)] font-mono-tabular text-[10px] font-bold inline-flex items-center justify-center">
                      {habitQueueCount}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global Toast Notification (top positioned & non-blocking so mobile buttons stay clear) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] px-4 py-2 rounded-full border text-xs font-medium shadow-[var(--shadow-panel)] backdrop-blur-md text-center ${
            toast.tone === 'danger'
              ? 'border-[var(--color-destructive)]/35 bg-[#261718]/95 text-[var(--color-destructive-text)]'
              : toast.tone === 'optimal'
                ? 'border-[var(--color-optimal)]/35 bg-[#15241B]/95 text-[var(--color-optimal-text)]'
                : toast.tone === 'warning'
                  ? 'border-[var(--color-warning)]/35 bg-[#252116]/95 text-[var(--color-warning)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface)]/95 text-[var(--color-foreground)]'
          }`}
        >
          {toast.message}
        </div>
      )}

      <ErrorBoundary title="Cửa sổ phụ gặp lỗi" compact>
        <Suspense fallback={null}>
          {hasMacPrompt && <MacPromptModal />}
          {syncModalOpen && <SyncCubeModal />}
          {testerModalOpen && <SmartCubeTesterModal />}
          {sessionsSheetOpen && <SessionsSheet />}
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}
