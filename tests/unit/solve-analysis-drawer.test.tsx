import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SolveAnalysisDrawer } from '../../src/features/playground/SolveAnalysisDrawer';
import { DataPage } from '../../src/features/data/DataPage';
import {
  buildInferredReplayGyroFrames,
  detectSolvedCrossFace,
  sampleGyroQuaternionAtMs,
} from '../../src/features/playground/replayGyro';
import {
  SOLVED_FACELETS,
  applyAlg,
  formatAlg,
  invertAlg,
} from '../../src/modules/cube-engine';
import { MockGanCubeClient } from '../../src/modules/gan-ble';
import {
  createTrainerDb,
  type SolveDetailRecord,
  type SolveRecord,
} from '../../src/modules/storage-backup';
import { useAppStore } from '../../src/stores/useAppStore';

afterEach(() => {
  cleanup();
});

const SAMPLE_SOLVE: SolveRecord = {
  id: 'solve-ui2',
  sessionId: 'sess-1',
  timestamp: Date.now() - 120_000,
  timeMs: 11_480,
  penalty: 'none',
  scramble: "R U R' U'",
  isSmartCube: true,
  stm: 29,
  tps: 2.53,
  fluencyPct: 79,
  deviceName: 'GAN i4',
  crossMs: 1050,
  f2lMs: 5500,
  ollMs: 1440,
  pllMs: 3490,
  habitDriftCount: 1,
};

const SAMPLE_DETAIL: SolveDetailRecord = {
  solveId: 'solve-ui2',
  moves: [
    { move: 'D', timestampMs: 1000 },
    { move: "R'", timestampMs: 1400 },
    { move: 'U', timestampMs: 2600 },
    { move: 'R', timestampMs: 2800 },
    { move: "U'", timestampMs: 3000 },
    { move: "R'", timestampMs: 3200 },
    { move: 'R', timestampMs: 3320 },
    { move: 'U', timestampMs: 3500 },
    { move: "R'", timestampMs: 3700 },
    { move: 'R', timestampMs: 4900 },
    { move: 'U', timestampMs: 5100 },
    { move: "R'", timestampMs: 5300 },
  ],
  phases: [
    {
      phase: 'Cross',
      startMoveIdx: 0,
      endMoveIdx: 2,
      recognitionMs: 0,
      executionMs: 1050,
      durationMs: 1050,
      stm: 2,
      tps: 1.9,
      fluencyPct: 86,
      qualityTag: 'optimal',
      moves: ['D', "R'"],
    },
    {
      phase: 'F2L-1',
      startMoveIdx: 2,
      endMoveIdx: 6,
      recognitionMs: 1200,
      executionMs: 1300,
      durationMs: 2500,
      stm: 4,
      tps: 1.6,
      fluencyPct: 92,
      qualityTag: 'smooth',
      slotColors: ['#22C55E', '#EF4444'],
      moves: ['U', 'R', "U'", "R'"],
      caseId: 'F2L-01',
      direction: 'FR',
      directionalId: 'F2L-01::FR',
    },
    {
      phase: 'OLL',
      startMoveIdx: 6,
      endMoveIdx: 9,
      recognitionMs: 120,
      executionMs: 1320,
      durationMs: 1440,
      stm: 3,
      tps: 2.08,
      fluencyPct: 88,
      qualityTag: 'predicted',
      moves: ['R', 'U', "R'"],
      caseId: 'OLL-27',
      direction: '0',
      directionalId: 'OLL-27::0',
    },
    {
      phase: 'PLL',
      startMoveIdx: 9,
      endMoveIdx: 12,
      recognitionMs: 1200,
      executionMs: 2290,
      durationMs: 3490,
      stm: 20,
      tps: 5.73,
      fluencyPct: 68,
      qualityTag: 'blunder',
      moves: ['R', 'U', "R'"],
      caseId: 'PLL-Jb',
      direction: '0',
      directionalId: 'PLL-Jb::0',
    },
  ],
  habitFindings: [
    {
      directionalId: 'PLL-Jb::0',
      caseId: 'PLL-Jb',
      direction: '0',
      phase: 'PLL',
      verdict: 'habit_drift',
      actualMoves: ['R', 'U', "R'"],
      actualStm: 20,
      actualTimeMs: 3490,
      savedAlgMoves: "R U R' F' R U R' U' R' F R2 U' R' U'",
      savedAlgStm: 14,
      baselineExecMs: 2100,
      stmDelta: 6,
      timeDeltaMs: 1390,
      queuedForSrs: true,
    },
  ],
};

describe('SolveAnalysisDrawer (ui2 Reconstruction & Step Analysis)', () => {
  it('renders OPTIMAL/SMOOTH/PREDICTED/BLUNDER badges, supports multi-step expandable callouts, and interactive Step Analysis matrix with TOTAL %', () => {
    render(
      <SolveAnalysisDrawer
        solve={SAMPLE_SOLVE}
        solveNumber={42}
        sessionName="Default Session"
        detail={SAMPLE_DETAIL}
        onClose={vi.fn()}
        onTogglePlus2={vi.fn()}
        onToggleDnf={vi.fn()}
        onDelete={vi.fn()}
        onUseScramble={vi.fn()}
        onStarFinding={vi.fn()}
        onCopyScramble={vi.fn()}
      />,
    );

    // Reconstruction tab displays all badges including SMOOTH and PREDICTED
    expect(screen.getByText('OPTIMAL')).toBeTruthy();
    expect(screen.getByText('SMOOTH')).toBeTruthy();
    expect(screen.getByText('PREDICTED')).toBeTruthy();
    expect(screen.getByText('BLUNDER')).toBeTruthy();

    // Auto-expanded callout exists for PREDICTED or BLUNDER; clicking SLOT 1 inside Reconstruction expands SMOOTH too!
    const reconPanel = screen.getByTestId('reconstruction-panel');
    fireEvent.click(within(reconPanel).getByText('SLOT 1'));
    expect(screen.getByTestId('step-callout-F2L-1')).toBeTruthy();
    expect(screen.getByText(/Nhịp xoay rất mượt mà/i)).toBeTruthy();

    // Switch to Step Analysis matrix
    fireEvent.click(screen.getByTestId('step-analysis-tab-btn'));
    const matrix = screen.getByTestId('step-analysis-matrix');
    expect(matrix).toBeTruthy();
    expect(within(matrix).getByText('RECOGNITION')).toBeTruthy();
    expect(within(matrix).getByText('EXECUTION')).toBeTruthy();
    expect(within(matrix).getByText('STEP TIME')).toBeTruthy();
    expect(within(matrix).getByText('TOTAL TIME')).toBeTruthy();
    expect(within(matrix).getByText('TURNS')).toBeTruthy();
    expect(within(matrix).getByText('TPS')).toBeTruthy();

    // Clicking OLL column spotlights it (data-active="true")
    const ollCol = screen.getByTestId('step-col-OLL');
    fireEvent.click(ollCol);
    expect(ollCol.getAttribute('data-active')).toBe('true');

    // TOTAL column shows Recognition % and Execution %
    const totalCol = screen.getByTestId('step-col-TOTAL');
    expect(totalCol.textContent).toContain('TOTAL');
    expect(totalCol.textContent).toMatch(/\(\d+%\)/);
  });

  it('displays X-CROSS and accurate SLOT 2/3/4 numbering when Cross solves an F2L pair', () => {
    const xCrossDetail: SolveDetailRecord = {
      solveId: 'solve-xcross',
      moves: [
        { move: "F'", timestampMs: 1000 },
        { move: 'L', timestampMs: 1400 },
        { move: 'U2', timestampMs: 2000 },
        { move: "B'", timestampMs: 2300 },
        { move: "U'", timestampMs: 2500 },
        { move: 'B', timestampMs: 2700 },
        { move: 'U2', timestampMs: 3200 },
        { move: 'B', timestampMs: 3500 },
        { move: 'U', timestampMs: 3700 },
        { move: "B'", timestampMs: 3900 },
        { move: 'U', timestampMs: 4300 },
        { move: 'R', timestampMs: 4500 },
        { move: 'U', timestampMs: 4700 },
        { move: "R'", timestampMs: 4900 },
      ],
      phases: [
        {
          phase: 'Cross',
          startMoveIdx: 0,
          endMoveIdx: 2,
          recognitionMs: 0,
          executionMs: 1400,
          durationMs: 1400,
          stm: 12,
          tps: 4.1,
          fluencyPct: 82,
          qualityTag: 'brilliant',
          phaseMerged: true,
          moves: ["F'", 'L'],
        },
        {
          phase: 'F2L-2',
          startMoveIdx: 2,
          endMoveIdx: 6,
          recognitionMs: 600,
          executionMs: 700,
          durationMs: 1300,
          stm: 4,
          tps: 3.08,
          fluencyPct: 84,
          qualityTag: 'optimal',
          phaseMerged: false,
          slotColors: ['#3B82F6', '#EF4444'],
          moves: ['U2', "B'", "U'", 'B'],
          caseId: 'F2L-3',
          direction: 'BL',
          directionalId: 'F2L-3::BL',
        },
        {
          phase: 'F2L-3',
          startMoveIdx: 6,
          endMoveIdx: 10,
          recognitionMs: 500,
          executionMs: 700,
          durationMs: 1200,
          stm: 4,
          tps: 3.33,
          fluencyPct: 84,
          qualityTag: 'optimal',
          phaseMerged: false,
          slotColors: ['#3B82F6', '#F97316'],
          moves: ['U2', 'B', 'U', "B'"],
          caseId: 'F2L-4',
          direction: 'BR',
          directionalId: 'F2L-4::BR',
        },
        {
          phase: 'F2L-4',
          startMoveIdx: 10,
          endMoveIdx: 14,
          recognitionMs: 400,
          executionMs: 600,
          durationMs: 1000,
          stm: 4,
          tps: 4.0,
          fluencyPct: 88,
          qualityTag: 'optimal',
          phaseMerged: false,
          slotColors: ['#22C55E', '#F97316'],
          moves: ['U', 'R', 'U', "R'"],
          caseId: 'F2L-21',
          direction: 'FR',
          directionalId: 'F2L-21::FR',
        },
      ],
      habitFindings: [],
    };

    render(
      <SolveAnalysisDrawer
        solve={{ ...SAMPLE_SOLVE, id: 'solve-xcross' }}
        solveNumber={99}
        sessionName="Default Session"
        detail={xCrossDetail}
        onClose={vi.fn()}
        onTogglePlus2={vi.fn()}
        onToggleDnf={vi.fn()}
        onDelete={vi.fn()}
        onUseScramble={vi.fn()}
        onStarFinding={vi.fn()}
        onCopyScramble={vi.fn()}
      />,
    );

    const recon = screen.getByTestId('reconstruction-panel');
    expect(within(recon).getByText(/X-CROSS \[1\.40\]/)).toBeTruthy();
    expect(within(recon).getByText('SLOT 2')).toBeTruthy();
    expect(within(recon).getByText('SLOT 3')).toBeTruthy();
    expect(within(recon).getByText('SLOT 4')).toBeTruthy();
    expect(within(recon).queryByText('SLOT 1')).toBeNull();
    expect(within(recon).queryByText('SLOT 2+')).toBeNull();

    // Switch to Step analysis and verify X-CROSS + SLOT 2/3/4 column headers match!
    fireEvent.click(screen.getByTestId('step-analysis-tab-btn'));
    const matrix = screen.getByTestId('step-analysis-matrix');
    expect(within(matrix).getByText('X-CROSS')).toBeTruthy();
    expect(within(matrix).getByText('SLOT 2')).toBeTruthy();
    expect(within(matrix).getByText('SLOT 3')).toBeTruthy();
    expect(within(matrix).getByText('SLOT 4')).toBeTruthy();
  });

  it('renders Scramble card with Copy and Use Scramble buttons, centered desktop modal, and fallback reconstruction for hand-scrambled solves', () => {
    const onCopy = vi.fn();
    const onUse = vi.fn();
    const onClose = vi.fn();

    const { rerender } = render(
      <SolveAnalysisDrawer
        solve={SAMPLE_SOLVE}
        solveNumber={77}
        sessionName="1"
        detail={SAMPLE_DETAIL}
        onClose={onClose}
        onTogglePlus2={vi.fn()}
        onToggleDnf={vi.fn()}
        onDelete={vi.fn()}
        onUseScramble={onUse}
        onStarFinding={vi.fn()}
        onCopyScramble={onCopy}
      />,
    );

    // Centered desktop modal container
    const modal = screen.getByTestId('solve-detail-modal');
    expect(modal.className).toContain('md:max-w-[940px]');
    expect(modal.className).toContain('md:rounded-[28px]');

    // Scramble card with explicit Copy & Use Scramble buttons
    const scrambleCard = screen.getByTestId('solve-scramble-card');
    expect(within(scrambleCard).getByTestId('solve-scramble-text').textContent).toContain("R U R' U'");

    fireEvent.click(screen.getByTestId('copy-scramble-btn'));
    expect(onCopy).toHaveBeenCalledWith("R U R' U'");
    expect(screen.getByTestId('copy-scramble-btn').textContent).toContain('Đã copy');

    fireEvent.click(screen.getByTestId('use-scramble-btn'));
    expect(onUse).toHaveBeenCalledWith("R U R' U'");
    expect(onClose).toHaveBeenCalledTimes(1);

    // Even when solve.scramble is empty (hand scramble), reconstruct exact scramble from moves!
    onCopy.mockClear();
    onUse.mockClear();
    rerender(
      <SolveAnalysisDrawer
        solve={{ ...SAMPLE_SOLVE, id: 'solve-hand', scramble: '' }}
        solveNumber={78}
        sessionName="Hand"
        detail={{
          ...SAMPLE_DETAIL,
          solveId: 'solve-hand',
          moves: [
            { move: 'R', timestampMs: 1000 },
            { move: 'U', timestampMs: 1200 },
            { move: "R'", timestampMs: 1400 },
          ],
        }}
        onClose={onClose}
        onTogglePlus2={vi.fn()}
        onToggleDnf={vi.fn()}
        onDelete={vi.fn()}
        onUseScramble={onUse}
        onStarFinding={vi.fn()}
        onCopyScramble={onCopy}
      />,
    );

    const handCard = screen.getByTestId('solve-scramble-card');
    expect(handCard.textContent).toContain('Scramble tái tạo từ lượt giải');
    expect(within(handCard).getByTestId('solve-scramble-text').textContent).toBe("R U' R'");
    fireEvent.click(screen.getByTestId('copy-scramble-btn'));
    expect(onCopy).toHaveBeenCalledWith("R U' R'");
  });

  it('toggles Replay Gyro ON/OFF cleanly for both recorded GAN i4 gyroFrames and legacy solves without gyroFrames', () => {
    const recordedDetail: SolveDetailRecord = {
      ...SAMPLE_DETAIL,
      gyroFrames: [
        { tMs: 0, q: [0, 0, 1, 0] },
        { tMs: 2000, q: [0.15, -0.25, 0.94, 0.16] },
        { tMs: 4300, q: [0, 0, 1, 0] },
      ],
    };

    const { rerender } = render(
      <SolveAnalysisDrawer
        solve={SAMPLE_SOLVE}
        solveNumber={77}
        sessionName="1"
        detail={recordedDetail}
        onClose={vi.fn()}
        onTogglePlus2={vi.fn()}
        onToggleDnf={vi.fn()}
        onDelete={vi.fn()}
        onUseScramble={vi.fn()}
        onStarFinding={vi.fn()}
        onCopyScramble={vi.fn()}
      />,
    );

    const replayCard = screen.getByTestId('solve-replay-card');
    const cube = within(replayCard).getByTestId('cube-3d');
    const gyroSwitch = screen.getByTestId('replay-gyro-switch');

    // Default Gyro ON -> applies recorded GAN i4 IMU quaternion
    expect(gyroSwitch.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('replay-gyro-mode-label').textContent).toBe('Gyro · GAN i4 IMU');
    expect(cube.getAttribute('data-has-quaternion')).toBe('true');
    const initialQuat = cube.getAttribute('data-quat');
    expect(initialQuat).toBe('0.00,0.00,1.00,0.00');

    // Step forward into F2L where recorded gyro tilted -> quaternion updates dynamically!
    const scrubber = within(replayCard).getByLabelText('Thanh tua phát lại 3D');
    fireEvent.change(scrubber, { target: { value: '5' } });
    const midQuat = cube.getAttribute('data-quat');
    expect(midQuat).not.toBe(initialQuat);

    // Toggle Gyro OFF -> locks to neutral fixed view (quaternion = null)
    fireEvent.click(gyroSwitch);
    expect(gyroSwitch.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('replay-gyro-mode-label').textContent).toBe('Góc nhìn cố định');
    expect(cube.getAttribute('data-has-quaternion')).toBe('false');
    expect(cube.getAttribute('data-quat')).toBe('');

    // Re-enable Gyro on a legacy solve without recorded gyroFrames -> uses inferred CFOP hold orientation!
    fireEvent.click(gyroSwitch);
    rerender(
      <SolveAnalysisDrawer
        solve={{ ...SAMPLE_SOLVE, id: 'solve-legacy' }}
        solveNumber={50}
        sessionName="Legacy"
        detail={{ ...SAMPLE_DETAIL, solveId: 'solve-legacy', gyroFrames: undefined }}
        onClose={vi.fn()}
        onTogglePlus2={vi.fn()}
        onToggleDnf={vi.fn()}
        onDelete={vi.fn()}
        onUseScramble={vi.fn()}
        onStarFinding={vi.fn()}
        onCopyScramble={vi.fn()}
      />,
    );
    expect(screen.getByTestId('replay-gyro-mode-label').textContent).toBe('Gyro · Góc cầm CFOP');
    const legacyCube = within(screen.getByTestId('solve-replay-card')).getByTestId('cube-3d');
    expect(legacyCube.getAttribute('data-has-quaternion')).toBe('true');
    expect(legacyCube.getAttribute('data-quat')).not.toBe('');
  });

  it('interpolates shortest-arc SLERP quaternions accurately and records GAN i4 gyroFrames during live smart solves', async () => {
    // 1. Pure SLERP shortest-arc test (handles antipodal sign flip dot < 0 cleanly)
    const frames = [
      { tMs: 0, q: [0, 0, 0, 1] as [number, number, number, number] },
      { tMs: 1000, q: [0, -Math.SQRT1_2, 0, -Math.SQRT1_2] as [number, number, number, number] },
    ];
    const mid = sampleGyroQuaternionAtMs(frames, 500)!;
    expect(Math.hypot(mid[0], mid[1], mid[2], mid[3])).toBeCloseTo(1, 5);
    expect(Math.abs(mid[1])).toBeCloseTo(Math.sin(Math.PI / 8), 3);

    // 2. Detects solved White (U) cross face and synthesizes non-identity Yellow-top hold frames
    expect(detectSolvedCrossFace([SOLVED_FACELETS], [])).toBe('U');
    const inferred = buildInferredReplayGyroFrames({
      states: [SOLVED_FACELETS, SOLVED_FACELETS],
      moves: SAMPLE_DETAIL.moves,
      phases: SAMPLE_DETAIL.phases,
      totalTimeMs: SAMPLE_SOLVE.timeMs,
    });
    expect(inferred.length).toBeGreaterThanOrEqual(4);

    // 3. Store E2E: Mock GAN i4 solve records real gyroFrames and persists them to solveDetails
    const db = createTrainerDb(`replay-gyro-test-${Date.now()}`);
    await useAppStore.getState().init(db);
    await useAppStore.getState().connectSmartCube(true);
    const mock = useAppStore.getState().client as MockGanCubeClient;

    const solution = "R U R' U'";
    const scramble = formatAlg(invertAlg(solution));
    useAppStore.getState().setScramble(scramble);
    mock.setFacelets(applyAlg(SOLVED_FACELETS, scramble));
    useAppStore.getState().setTimerPhase('ready');

    const baseTs = Date.now();
    mock.emitRawGyro([0, 0, 1, 0], 0);
    mock.emitQuarterMove('R', 1, baseTs);
    mock.emitRawGyro([0.14, -0.2, 0.96, 0.12], 300);
    mock.emitQuarterMove('U', 1, baseTs + 300);
    mock.emitRawGyro([0.1, 0.18, 0.97, -0.1], 600);
    mock.emitQuarterMove('R', -1, baseTs + 600);
    mock.emitQuarterMove('U', -1, baseTs + 900);

    // Wait for async stopTimerNow persistence
    await vi.waitFor(() => {
      expect(useAppStore.getState().timerPhase).toBe('finished');
    });

    const latestId = useAppStore.getState().lastSolveId!;
    const savedDetail = await db.solveDetails.get(latestId);
    expect(savedDetail?.gyroFrames?.length).toBeGreaterThanOrEqual(3);
    expect(savedDetail?.gyroFrames?.[0]?.tMs).toBe(0);

    await useAppStore.getState().disconnectSmartCube();
    await db.delete();
  });

  it('clicks recognized case pills (F2L / AF2L / OLL / PLL) in Reconstruction and Step Analysis to navigate directly to the corresponding Algorithms case page', async () => {
    const onClose = vi.fn();
    const db = createTrainerDb(`case-deeplink-test-${Date.now()}`);
    await useAppStore.getState().init(db);
    useAppStore.getState().setRoute('playground');

    const af2lDetail: SolveDetailRecord = {
      ...SAMPLE_DETAIL,
      phases: SAMPLE_DETAIL.phases.map((p) =>
        p.phase === 'F2L-1'
          ? {
              ...p,
              caseId: 'AF2L-22',
              direction: 'BL',
              directionalId: 'AF2L-22::BL',
            }
          : p,
      ),
    };

    const { unmount } = render(
      <SolveAnalysisDrawer
        solve={SAMPLE_SOLVE}
        solveNumber={77}
        sessionName="1"
        detail={af2lDetail}
        onClose={onClose}
        onTogglePlus2={vi.fn()}
        onToggleDnf={vi.fn()}
        onDelete={vi.fn()}
        onUseScramble={vi.fn()}
        onStarFinding={vi.fn()}
        onCopyScramble={vi.fn()}
      />,
    );

    // 1. Click AF2L 22 pill in Reconstruction -> closes drawer, routes to 'algorithms', targets AF2L-22::BL
    fireEvent.click(screen.getByTestId('case-link-recon-F2L-1'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().route).toBe('algorithms');
    expect(useAppStore.getState().pendingAlgorithmTarget).toMatchObject({
      caseId: 'AF2L-22',
      direction: 'BL',
    });

    // 2. Click OLL 27 pill in Step Analysis matrix -> routes to 'algorithms', targets OLL-27::0
    useAppStore.getState().setRoute('playground');
    fireEvent.click(screen.getByTestId('case-link-step-OLL'));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(useAppStore.getState().route).toBe('algorithms');
    expect(useAppStore.getState().pendingAlgorithmTarget).toMatchObject({
      caseId: 'OLL-27',
      direction: '0',
    });
    unmount();

    // 3. Mounting DataPage with pendingAlgorithmTarget for F2L-21::BL opens F2L Algorithms & CaseDetailSheet for F2L 21!
    useAppStore.getState().openAlgorithmCase('F2L-21', 'BL');
    render(<DataPage />);

    await vi.waitFor(
      () => {
        expect(useAppStore.getState().pendingAlgorithmTarget).toBeNull();
      },
      { timeout: 10_000 },
    );
    // CaseDetailSheet displays the exact F2L 21 dialog!
    const detailDialog = await screen.findByRole('dialog');
    expect(detailDialog.textContent).toContain('F2L 21');
    expect(detailDialog.textContent).toContain('BL');

    await db.delete();
  });
});
