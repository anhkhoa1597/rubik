import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  createTrainerDb,
  type SolveDetailRecord,
  type SolveRecord,
  type TrainerDb,
} from '../../src/modules/storage-backup';
import {
  computeAggregateCfopBreakdown,
  extractAverageWindow,
  formatAverageShareText,
} from '../../src/features/playground/stats';
import { AverageStatsModal } from '../../src/features/playground/AverageStatsModal';

const dbs: TrainerDb[] = [];

function makeSolve(id: string, timeMs: number, idxFromOldest: number): SolveRecord {
  return {
    id,
    sessionId: 'sess-1',
    timestamp: Date.now() - (20 - idxFromOldest) * 3_600_000,
    timeMs,
    penalty: 'none',
    scramble: "R U R' U'",
    isSmartCube: true,
    stm: 60 + (idxFromOldest % 5),
    tps: Number(((60 + (idxFromOldest % 5)) / (timeMs / 1000)).toFixed(2)),
    fluencyPct: 60,
    crossMs: 1800,
    f2lMs: 6500,
    ollMs: 1700,
    pllMs: 2200,
    habitDriftCount: 0,
  };
}

function makeDetail(solveId: string): SolveDetailRecord {
  return {
    solveId,
    moves: [],
    habitFindings: [],
    phases: [
      { phase: 'Cross', startMoveIdx: 0, endMoveIdx: 6, durationMs: 1800, recognitionMs: 300, executionMs: 1500, stm: 7, tps: 3.89, moves: [] },
      { phase: 'F2L-1', startMoveIdx: 7, endMoveIdx: 14, durationMs: 1700, recognitionMs: 700, executionMs: 1000, stm: 8, tps: 4.71, moves: [] },
      { phase: 'F2L-2', startMoveIdx: 15, endMoveIdx: 22, durationMs: 1600, recognitionMs: 650, executionMs: 950, stm: 8, tps: 5.0, moves: [] },
      { phase: 'F2L-3', startMoveIdx: 23, endMoveIdx: 30, durationMs: 1550, recognitionMs: 600, executionMs: 950, stm: 7, tps: 4.52, moves: [] },
      { phase: 'F2L-4', startMoveIdx: 31, endMoveIdx: 38, durationMs: 1350, recognitionMs: 620, executionMs: 730, stm: 8, tps: 5.93, moves: [] },
      { phase: 'OLL', startMoveIdx: 39, endMoveIdx: 48, durationMs: 1750, recognitionMs: 550, executionMs: 1200, stm: 10, tps: 5.71, moves: [] },
      { phase: 'PLL', startMoveIdx: 49, endMoveIdx: 60, durationMs: 2350, recognitionMs: 750, executionMs: 1600, stm: 12, tps: 5.11, moves: [] },
    ],
  };
}

afterEach(async () => {
  while (dbs.length > 0) {
    const db = dbs.pop();
    if (db) {
      db.close();
      await db.delete();
    }
  }
});

describe('AverageStatsModal & window stats extraction', () => {
  it('extracts WCA ao12 window with exact green best & red worst trimmed solves and aggregates CFOP phases', () => {
    // Chronological 12 solves: index 1 (10.11s) is fastest, index 8 (15.73s) is slowest
    const timesChrono = [12480, 10110, 11470, 14990, 14340, 14130, 11960, 10130, 15730, 11300, 14810, 10730];
    const chronoSolves = timesChrono.map((ms, i) => makeSolve(`s-${i + 1}`, ms, i));
    const newestFirst = [...chronoSolves].reverse();

    const win = extractAverageWindow(newestFirst, 'ao12', 'now');
    expect(win).not.toBeNull();
    expect(win!.solvesChronological).toHaveLength(12);
    expect(win!.solvesChronological[1]?.trimRole).toBe('best');
    expect(win!.solvesChronological[8]?.trimRole).toBe('worst');
    expect(win!.solvesChronological[0]?.trimRole).toBe('counted');
    expect(win!.averageMs).toBe(12634); // exact WCA trimmed mean of the 10 middle times

    const detailsMap = new Map(chronoSolves.map((s) => [s.id, makeDetail(s.id)]));
    const cfop = computeAggregateCfopBreakdown(chronoSolves, detailsMap);
    expect(cfop).not.toBeNull();
    expect(cfop!.f2lSlots).toHaveLength(4);
    expect(cfop!.f2lSlots[3]?.totalMs).toBeCloseTo(1350, 1);
    expect(cfop!.f2lSlots[3]?.recogMs).toBeCloseTo(620, 1);
    expect(cfop!.f2lTotal.totalMs).toBeCloseTo(6200, 1);

    const share = formatAverageShareText(win!, 'Default Session');
    expect(share).toContain('ao12 (NOW): 12.63');
    expect(share).toContain('(10.11)');
    expect(share).toContain('(15.73)');
  });

  it('renders AverageStatsModal, shows F2L Slot 4 + F2L Totals tooltip on phase click, and drills into solve on row click', async () => {
    const db = createTrainerDb(`avg-modal-${Date.now()}-${Math.random()}`);
    dbs.push(db);

    const timesChrono = [12480, 10110, 11470, 14990, 14340];
    const chronoSolves = timesChrono.map((ms, i) => makeSolve(`ao5-${i + 1}`, ms, i));
    await db.solveDetails.bulkPut(chronoSolves.map((s) => makeDetail(s.id)));

    const onSelectSolve = vi.fn();
    const onCopyShare = vi.fn();
    const onClose = vi.fn();

    render(
      <AverageStatsModal
        db={db}
        solves={[...chronoSolves].reverse()}
        sessionName="Default Session"
        selection={{ key: 'ao5', kind: 'now' }}
        onClose={onClose}
        onSelectSolve={onSelectSolve}
        onCopyShare={onCopyShare}
      />,
    );

    expect(screen.getByTestId('average-stats-modal')).toBeTruthy();
    expect(screen.getByTestId('avg-modal-time').textContent).toBe('12.76');
    expect(screen.getByText('(10.11)')).toBeTruthy();
    expect(screen.getByText('(14.99)')).toBeTruthy();

    // Wait for IndexedDB bulkGet details to hydrate the interactive CFOP phase bar
    const slot4Btn = await screen.findByRole('button', { name: /chi tiết trung bình F2L \(Slot 4\)/i });
    fireEvent.mouseEnter(slot4Btn);

    await waitFor(() => {
      const tip = screen.getByTestId('avg-phase-tooltip');
      expect(tip.textContent).toContain('F2L (Slot 4)');
      expect(tip.textContent).toContain('F2L Totals:');
      expect(tip.textContent).toContain('1.35s');
    });

    // Click solve row #1 -> opens individual solve detail
    fireEvent.click(screen.getByText('12.48'));
    expect(onSelectSolve).toHaveBeenCalledWith('ao5-1');

    // Click Share -> copies formatted summary
    fireEvent.click(screen.getByRole('button', { name: /chia sẻ/i }));
    expect(onCopyShare).toHaveBeenCalledTimes(1);
    expect(onCopyShare.mock.calls[0]?.[0]).toContain('ao5 (NOW): 12.76');
  });
});
