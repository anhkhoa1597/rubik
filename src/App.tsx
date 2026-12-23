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

const BRAND_CUBE_FACES: readonly {
  pts: readonly [[number, number], [number, number], [number, number], [number, number]];
  colors: readonly string[];
}[] = [
  // Top (U) face — vivid White/Yellow/Orange/Blue Rubik's brand pattern
  {
    pts: [
      [18, 3.5],
      [30.5, 10.6],
      [18, 17.8],
      [5.5, 10.6],
    ],
    colors: [
      '#ECE8E2', '#FFE62A', '#FF801F',
      '#3D7CE0', '#ECE8E2', '#FFE62A',
      '#1ABE57', '#ECE8E2', '#FF801F',
    ],
  },
  // Front-Left (F) face — Blue & Green
  {
    pts: [
      [5.5, 10.6],
      [18, 17.8],
      [18, 32.5],
      [5.5, 25.3],
    ],
    colors: [
      '#3D7CE0', '#1ABE57', '#3D7CE0',
      '#1ABE57', '#3D7CE0', '#ECE8E2',
      '#3D7CE0', '#3D7CE0', '#1ABE57',
    ],
  },
  // Front-Right (R) face — Orange & Red
  {
    pts: [
      [18, 17.8],
      [30.5, 10.6],
      [30.5, 25.3],
      [18, 32.5],
    ],
    colors: [
      '#FF801F', '#FFE62A', '#EB4242',
      '#FA8C38', '#FF801F', '#FF801F',
      '#FF801F', '#EB4242', '#FA8C38',
    ],
  },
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

function BrandCubeLogo() {
  return (
    <svg width="34" height="34" viewBox="0 0 36 36" className="shrink-0" aria-hidden="true">
      <polygon
        points="18,3.2 30.8,10.5 30.8,25.5 18,32.8 5.2,25.5 5.2,10.5"
        fill="#0D1014"
        stroke="#0D1014"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {BRAND_CUBE_FACES.map((face, fIdx) =>
        face.colors.map((fill, i) => {
          const r = Math.floor(i / 3);
          const c = i % 3;
          const pad = 0.055;
          const u0 = c / 3 + pad;
          const u1 = (c + 1) / 3 - pad;
          const v0 = r / 3 + pad;
          const v1 = (r + 1) / 3 - pad;
          const [p00, p10, p11, p01] = face.pts;
          const pts = [
            brandBilerp(p00, p10, p11, p01, u0, v0),
            brandBilerp(p00, p10, p11, p01, u1, v0),
            brandBilerp(p00, p10, p11, p01, u1, v1),
            brandBilerp(p00, p10, p11, p01, u0, v1),
          ]
            .map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)
            .join(' ');
          return <polygon key={`${fIdx}-${i}`} points={pts} fill={fill} />;
        }),
      )}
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

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--color-background)] text-[var(--color-foreground)]">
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
      <main className={`flex-1 flex flex-col ${isImmersive ? 'pb-4' : 'pb-20 sm:pb-4'}`}>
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
