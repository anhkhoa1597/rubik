import type { CfopSubset } from '../alg-catalog';
import type { DirectionId } from '../cube-engine';

export type AppRoute = 'playground' | 'training' | 'algorithms' | 'settings';
export type SubsetRouteId = 'ALL' | 'F2L_GROUP' | CfopSubset;
export type SettingsSectionId = 'hub' | 'devices' | 'preferences' | 'gestures' | 'backup';

export type DataSubRoute =
  | { kind: 'hub' }
  | { kind: 'history' }
  | { kind: 'insights' }
  | {
      kind: 'algorithms';
      subset: SubsetRouteId;
      caseId?: string;
      direction?: DirectionId;
    };

export type AppLocation =
  | { route: 'playground' }
  | { route: 'training' }
  | { route: 'algorithms'; dataView: DataSubRoute }
  | { route: 'settings'; section: SettingsSectionId };

const VALID_DIRECTIONS = new Set<string>(['FR', 'FL', 'BR', 'BL', '0', '90', '180', '270']);

const SLUG_TO_SUBSET: Record<string, SubsetRouteId> = {
  all: 'ALL',
  f2l: 'F2L_GROUP',
  af2l: 'F2L_GROUP',
  oll: 'OLL',
  pll: 'PLL',
  coll: 'COLL',
  wv: 'WV',
  zbll: 'ZBLL',
  ollcp: 'OLLCP',
  custom: 'CUSTOM',
};

const SUBSET_TO_SLUG: Record<SubsetRouteId, string> = {
  ALL: 'all',
  F2L_GROUP: 'f2l',
  F2L: 'f2l',
  AF2L: 'f2l',
  OLL: 'oll',
  PLL: 'pll',
  COLL: 'coll',
  WV: 'wv',
  ZBLL: 'zbll',
  OLLCP: 'ollcp',
  CUSTOM: 'custom',
};

const SUBSET_LABELS: Record<SubsetRouteId, string> = {
  ALL: 'Tất cả công thức',
  F2L_GROUP: 'F2L + AF2L',
  F2L: 'F2L',
  AF2L: 'AF2L',
  OLL: 'OLL',
  PLL: 'PLL',
  COLL: 'COLL',
  WV: 'Winter Variation',
  ZBLL: 'ZBLL',
  OLLCP: 'OLLCP',
  CUSTOM: 'Custom',
};

const VALID_SETTINGS_SECTIONS = new Set<SettingsSectionId>([
  'devices',
  'preferences',
  'gestures',
  'backup',
]);

function safeDecode(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

export function inferSubsetRouteFromCaseId(caseId: string): SubsetRouteId {
  const upper = caseId.trim().toUpperCase();
  if (upper.startsWith('F2L') || upper.startsWith('AF2L')) return 'F2L_GROUP';
  if (upper.startsWith('OLLCP')) return 'OLLCP';
  if (upper.startsWith('OLL')) return 'OLL';
  if (upper.startsWith('PLL')) return 'PLL';
  if (upper.startsWith('COLL')) return 'COLL';
  if (upper.startsWith('WV')) return 'WV';
  if (upper.startsWith('ZBLL')) return 'ZBLL';
  if (upper.startsWith('CUSTOM')) return 'CUSTOM';
  return 'ALL';
}

export function normalizeRouterBasePath(rawBase?: string): string {
  const trimmed = (rawBase ?? '/').trim();
  if (!trimmed || trimmed === '/') return '';
  const stripped = trimmed.replace(/^\/+|\/+$/g, '');
  return stripped ? `/${stripped}` : '';
}

export function getRouterBasePath(): string {
  return normalizeRouterBasePath(import.meta.env?.BASE_URL ?? '/');
}

/**
 * Parses a browser pathname + search string into a strongly typed SPA AppLocation.
 * Strips Vite's configured base path (e.g., `/rubik` on GitHub Pages) automatically.
 * Unknown paths safely fall back to Playground without ever throwing.
 */
export function parseAppUrl(
  pathname: string,
  search = '',
  basePath = getRouterBasePath(),
): AppLocation {
  const normalizedBase = normalizeRouterBasePath(basePath);
  let relativePathname = pathname;
  if (normalizedBase) {
    if (pathname === normalizedBase || pathname === `${normalizedBase}/`) {
      relativePathname = '/';
    } else if (pathname.startsWith(`${normalizedBase}/`)) {
      relativePathname = pathname.slice(normalizedBase.length);
    }
  }

  const segments = relativePathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0 || segments[0] === 'playground') {
    return { route: 'playground' };
  }

  const head = segments[0]!.toLowerCase();

  if (head === 'training') {
    return { route: 'training' };
  }

  if (head === 'history') {
    return { route: 'algorithms', dataView: { kind: 'history' } };
  }

  if (head === 'insights') {
    return { route: 'algorithms', dataView: { kind: 'insights' } };
  }

  if (head === 'algorithms' || head === 'data') {
    const sub = segments[1]?.toLowerCase();
    if (!sub) {
      return { route: 'algorithms', dataView: { kind: 'hub' } };
    }
    if (sub === 'history') {
      return { route: 'algorithms', dataView: { kind: 'history' } };
    }
    if (sub === 'insights') {
      return { route: 'algorithms', dataView: { kind: 'insights' } };
    }
    const subset = SLUG_TO_SUBSET[sub];
    if (subset) {
      const rawCaseId = segments[2] ? safeDecode(segments[2]) : undefined;
      const params = new URLSearchParams(search);
      const rawDir = params.get('dir');
      const direction =
        rawDir && VALID_DIRECTIONS.has(rawDir) ? (rawDir as DirectionId) : undefined;
      return {
        route: 'algorithms',
        dataView: {
          kind: 'algorithms',
          subset,
          ...(rawCaseId ? { caseId: rawCaseId } : {}),
          ...(rawCaseId && direction ? { direction } : {}),
        },
      };
    }
    return { route: 'algorithms', dataView: { kind: 'hub' } };
  }

  if (head === 'settings') {
    const sec = segments[1]?.toLowerCase() as SettingsSectionId | undefined;
    if (sec && VALID_SETTINGS_SECTIONS.has(sec)) {
      return { route: 'settings', section: sec };
    }
    return { route: 'settings', section: 'hub' };
  }

  return { route: 'playground' };
}

/**
 * Serializes an AppLocation into a clean URL path + preserved query string
 * (keeping persistent flags such as `?mockCube=1` intact across route changes).
 */
export function buildAppUrl(
  location: AppLocation,
  currentSearch = '',
  basePath = getRouterBasePath(),
): string {
  const params = new URLSearchParams(currentSearch);
  params.delete('dir');

  let path = '/playground';

  switch (location.route) {
    case 'playground':
      path = '/playground';
      break;
    case 'training':
      path = '/training';
      break;
    case 'algorithms': {
      const view = location.dataView;
      if (view.kind === 'hub') {
        path = '/algorithms';
      } else if (view.kind === 'history') {
        path = '/algorithms/history';
      } else if (view.kind === 'insights') {
        path = '/algorithms/insights';
      } else {
        const slug = SUBSET_TO_SLUG[view.subset] ?? 'all';
        path = `/algorithms/${slug}`;
        if (view.caseId) {
          path += `/${encodeURIComponent(view.caseId)}`;
          if (view.direction) {
            params.set('dir', view.direction);
          }
        }
      }
      break;
    }
    case 'settings':
      path = location.section === 'hub' ? '/settings' : `/settings/${location.section}`;
      break;
  }

  const normalizedBase = normalizeRouterBasePath(basePath);
  const fullPath = `${normalizedBase}${path}`;
  const qs = params.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}

export function getDocumentTitleForLocation(location: AppLocation): string {
  const base = 'CFOP GAN i4 Trainer';
  switch (location.route) {
    case 'playground':
      return `${base} — Playground`;
    case 'training':
      return `${base} — Training`;
    case 'algorithms': {
      const view = location.dataView;
      if (view.kind === 'hub') return `${base} — Data & Algs`;
      if (view.kind === 'history') return `${base} — History`;
      if (view.kind === 'insights') return `${base} — Insights`;
      if (view.caseId) {
        const readable = view.caseId.replace(/-/g, ' ');
        return view.direction
          ? `${readable} (${view.direction}) — ${base}`
          : `${readable} — ${base}`;
      }
      return `${base} — ${SUBSET_LABELS[view.subset] ?? 'Algorithms'}`;
    }
    case 'settings': {
      const names: Record<SettingsSectionId, string> = {
        hub: 'Cài đặt',
        devices: 'Thiết bị GAN i4',
        preferences: 'Tùy chỉnh',
        gestures: 'Cử chỉ điều khiển',
        backup: 'Sao lưu dữ liệu',
      };
      return `${base} — ${names[location.section]}`;
    }
  }
}

export function readInitialAppLocation(): AppLocation {
  if (typeof window === 'undefined') {
    return { route: 'playground' };
  }
  return parseAppUrl(window.location.pathname, window.location.search);
}

export function syncBrowserUrl(location: AppLocation, mode: 'push' | 'replace' = 'push'): void {
  if (typeof window === 'undefined' || !window.history) return;
  try {
    const nextUrl = buildAppUrl(location, window.location.search);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (nextUrl !== currentUrl) {
      if (mode === 'replace') {
        window.history.replaceState({ appSpa: true }, '', nextUrl);
      } else {
        window.history.pushState({ appSpa: true }, '', nextUrl);
      }
    }
    document.title = getDocumentTitleForLocation(location);
  } catch {
    // Ignore SecurityError in sandboxed/file:// test origins
  }
}
