import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildAppUrl,
  getDocumentTitleForLocation,
  parseAppUrl,
  type AppLocation,
} from '../../src/modules/router/appRouter';
import { useAppStore } from '../../src/stores/useAppStore';

afterEach(() => {
  window.history.replaceState({}, '', '/playground');
  useAppStore.setState({
    route: 'playground',
    routeHistory: [],
    dataSubRoute: { kind: 'hub' },
    settingsSection: 'hub',
    pendingAlgorithmTarget: null,
  });
});

describe('SPA URL Router (appRouter + store browser history sync)', () => {
  it('parses and builds clean URLs across Playground, Training, Data/Algorithms deep cases, and Settings', () => {
    expect(parseAppUrl('/')).toEqual({ route: 'playground' });
    expect(parseAppUrl('/playground')).toEqual({ route: 'playground' });
    expect(parseAppUrl('/training')).toEqual({ route: 'training' });
    expect(parseAppUrl('/algorithms')).toEqual({
      route: 'algorithms',
      dataView: { kind: 'hub' },
    });
    expect(parseAppUrl('/algorithms/history')).toEqual({
      route: 'algorithms',
      dataView: { kind: 'history' },
    });
    expect(parseAppUrl('/algorithms/insights')).toEqual({
      route: 'algorithms',
      dataView: { kind: 'insights' },
    });
    expect(parseAppUrl('/algorithms/f2l/F2L-21', '?dir=BL&mockCube=1')).toEqual({
      route: 'algorithms',
      dataView: {
        kind: 'algorithms',
        subset: 'F2L_GROUP',
        caseId: 'F2L-21',
        direction: 'BL',
      },
    });
    expect(parseAppUrl('/settings/devices')).toEqual({
      route: 'settings',
      section: 'devices',
    });
    // Unknown paths gracefully fall back to Playground
    expect(parseAppUrl('/unknown/path')).toEqual({ route: 'playground' });
  });

  it('preserves ?mockCube=1 query flag while updating route path and ?dir param cleanly', () => {
    const caseLoc: AppLocation = {
      route: 'algorithms',
      dataView: {
        kind: 'algorithms',
        subset: 'F2L_GROUP',
        caseId: 'F2L-21',
        direction: 'BL',
      },
    };
    expect(buildAppUrl(caseLoc, '?mockCube=1')).toBe('/algorithms/f2l/F2L-21?mockCube=1&dir=BL');
    expect(buildAppUrl({ route: 'training' }, '?mockCube=1&dir=BL')).toBe('/training?mockCube=1');
    expect(getDocumentTitleForLocation(caseLoc)).toContain('F2L 21 (BL)');
  });

  it('syncs store route/subview transitions to window.location and restores cleanly on popstate', () => {
    useAppStore.getState().setRoute('training');
    expect(window.location.pathname).toBe('/training');

    useAppStore.getState().openAlgorithmCase('AF2L-22', 'FL');
    expect(window.location.pathname).toBe('/algorithms/f2l/AF2L-22');
    expect(window.location.search).toBe('?dir=FL');

    useAppStore.getState().setSettingsSection('backup');
    expect(window.location.pathname).toBe('/settings/backup');

    // Simulate browser Back / F5 landing on /algorithms/oll/OLL-27?dir=90
    window.history.replaceState({}, '', '/algorithms/oll/OLL-27?dir=90');
    useAppStore.getState().syncFromBrowserLocation();

    const state = useAppStore.getState();
    expect(state.route).toBe('algorithms');
    expect(state.dataSubRoute).toEqual({
      kind: 'algorithms',
      subset: 'OLL',
      caseId: 'OLL-27',
      direction: '90',
    });
    expect(state.pendingAlgorithmTarget).toMatchObject({
      caseId: 'OLL-27',
      direction: '90',
    });
  });

  it('supports subpath deployments such as GitHub Pages (/rubik/) cleanly', () => {
    expect(parseAppUrl('/rubik/', '', '/rubik/')).toEqual({ route: 'playground' });
    expect(parseAppUrl('/rubik/training', '', '/rubik/')).toEqual({ route: 'training' });
    expect(
      parseAppUrl('/rubik/algorithms/f2l/F2L-21', '?dir=BL&mockCube=1', '/rubik/'),
    ).toEqual({
      route: 'algorithms',
      dataView: {
        kind: 'algorithms',
        subset: 'F2L_GROUP',
        caseId: 'F2L-21',
        direction: 'BL',
      },
    });
    expect(
      buildAppUrl(
        {
          route: 'algorithms',
          dataView: {
            kind: 'algorithms',
            subset: 'F2L_GROUP',
            caseId: 'F2L-21',
            direction: 'BL',
          },
        },
        '?mockCube=1',
        '/rubik/',
      ),
    ).toBe('/rubik/algorithms/f2l/F2L-21?mockCube=1&dir=BL');
  });
});
