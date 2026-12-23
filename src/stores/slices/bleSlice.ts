import {
  SOLVED_FACELETS,
  advanceScrambleTracker,
  applyMove,
  createScrambleTracker,
  isSolved,
  mapMoveZ2,
  publishLiveGyro,
  recordLiveMove,
  type FaceChar,
} from '../../modules/cube-engine';
import {
  GanBleClient,
  MockGanCubeClient,
  SCREEN_Z2_QUAT,
  type SmartCubeClient,
  type SmartCubeEvent,
} from '../../modules/gan-ble';
import {
  ACTION_LABELS,
  GestureDetector,
  type GestureAction,
  type GestureId4,
  type GestureTrigger,
} from '../../modules/gesture-engine';
import {
  lookupDeviceMac,
  saveDeviceMac,
  updateSettings,
  type TimedMove,
} from '../../modules/storage-backup';
import { playGestureTick, playReadyBeep } from '../../features/playground/audio';
import {
  buildPlaygroundReconcilePatch,
  consumeStoppingSolveOverturn,
  getActiveSession,
  getCurrentGestureContext,
  isStoppingSolveActive,
  isTrainingResult4xActive,
  pushActiveSolveGyroFrame,
  recordOverturnDuringStop,
  resetActiveSolveGyroFrames,
  resetSolveClockAnchor,
  resolvePreciseMoveTimestampMs,
  type AppSliceCreator,
  type BleSlice,
} from './shared';

let activeClientUnsub: (() => void) | null = null;
let intentionalDisconnectInProgress = false;

export const createBleSlice: AppSliceCreator<BleSlice> = (set, get) => ({
  client: null,
  isMockCube: false,
  connectionStatus: 'disconnected',
  connectionError: null,
  unexpectedDisconnect: false,
  lastConnectedDeviceName: null,
  lastConnectedWasMock: false,
  deviceName: null,
  batteryLevel: null,
  facelets: SOLVED_FACELETS,
  lastCubeMove: null,
  quaternion: null,
  gyroStraightFront: false,
  gestureDetector: new GestureDetector(),
  externalMoveListeners: new Set(),
  externalGestureListeners: new Set(),

  setCubeMode: async (cubeMode) => {
    const state = get();
    if (cubeMode === 'regular' && state.connectionStatus === 'connected') {
      await state.disconnectSmartCube();
    }
    await state.saveSettingsPatch({ cubeMode });
    const nextState = get();
    const activeSess = getActiveSession(nextState);
    const reconciled = buildPlaygroundReconcilePatch({
      scramble: nextState.scramble,
      baseTracker: createScrambleTracker(nextState.scramble),
      facelets: nextState.facelets,
      activeSess,
      settings: nextState.settings,
      connectionStatus: nextState.connectionStatus,
      timerPhase: 'idle',
      manualHoldReady: false,
    });
    set({
      timerPhase: reconciled.timerPhase,
      scrambleTracker: reconciled.scrambleTracker,
      scrambleProgressIdx: reconciled.scrambleProgressIdx,
      scrambleCompleted: reconciled.scrambleCompleted,
    });
    state.showToast(
      cubeMode === 'regular'
        ? 'Đã chuyển sang chế độ Rubik thường (chạm / Space)'
        : 'Đã chuyển sang chế độ Smart Cube (GAN i4)',
      'info',
    );
  },

  setGyroEnabled: async (gyroEnabled) => {
    await get().saveSettingsPatch({ gyroEnabled });
    if (!gyroEnabled) {
      publishLiveGyro(null);
      set({ quaternion: null });
    } else {
      get().resetGyro();
    }
    get().showToast(
      gyroEnabled ? 'Đã bật cảm biến Gyro trên GAN i4' : 'Đã tắt Gyro trên Rubik (khóa góc nhìn)',
      'info',
    );
  },

  confirmSyncCorrect: () => {
    const curr = get();
    curr.gestureDetector.reset();
    const activeSess = getActiveSession(curr);
    const reconciled = buildPlaygroundReconcilePatch({
      scramble: curr.scramble,
      baseTracker: curr.scrambleTracker,
      facelets: curr.facelets,
      activeSess,
      settings: curr.settings,
      connectionStatus: curr.connectionStatus,
      timerPhase: curr.timerPhase,
      manualHoldReady: curr.manualHoldReady,
      allowDropFromReady: true,
    });
    set({
      syncModalOpen: false,
      scrambleTracker: reconciled.scrambleTracker,
      scrambleProgressIdx: reconciled.scrambleProgressIdx,
      scrambleCompleted: reconciled.scrambleCompleted,
      timerPhase: reconciled.timerPhase,
      manualHoldReady: reconciled.manualHoldReady,
      ...(reconciled.inspectionElapsedSec !== undefined
        ? {
            inspectionElapsedSec: reconciled.inspectionElapsedSec,
            inspectionRemainingSec: reconciled.inspectionRemainingSec,
            inspectionPenalty: reconciled.inspectionPenalty,
          }
        : {}),
    });
    if (reconciled.transitionedToReady || reconciled.scrambleCompleted) {
      playReadyBeep(curr.settings.soundEnabled && (curr.settings.readySounds || true));
      curr.showToast('Đã đồng bộ & khớp trạng thái scramble — sẵn sàng!', 'optimal');
    } else {
      curr.showToast('Đã xác nhận đồng bộ khối GAN i4', 'optimal');
    }
  },

  markCubeSolvedAndCloseSync: async () => {
    await get().resetCubeState();
    get().gestureDetector.reset();
    set({ syncModalOpen: false });
    get().showToast('Đã đặt lại trạng thái khối về đã giải', 'optimal');
  },

  connectSmartCube: async (useMock = false) => {
    const state = get();
    await state.disconnectSmartCube();

    const db = state.db;
    const client: SmartCubeClient = useMock
      ? new MockGanCubeClient()
      : new GanBleClient({
          lookupMac: (name, id) => lookupDeviceMac(db, name, id),
          requestManualMac: (deviceName) =>
            new Promise<string | null>((resolve) => {
              set({ macPrompt: { deviceName, resolve } });
            }),
          saveMac: (name, mac, id) => saveDeviceMac(db, name, mac, id),
        });

    const handleGestureTrigger = async (trigger: GestureTrigger) => {
      const curr = get();
      for (const fn of curr.externalGestureListeners) {
        fn(trigger);
      }

      const action: GestureAction = trigger.action;
      if (action === 'PLAYGROUND_ABORT_SOLVE') {
        await curr.abortActiveSolve('U8');
        return;
      }

      playGestureTick(curr.settings.soundEnabled);
      curr.showToast(`${trigger.gesture} → ${ACTION_LABELS[action]}`, 'info');

      switch (action) {
        case 'RESET_GYRO':
          curr.resetGyro();
          break;
        case 'RESET_CUBE':
          await curr.resetCubeState();
          break;
        case 'NAV_BACK':
          curr.navigateBack();
          break;
        case 'NAV_PLAYGROUND':
          curr.setRoute('playground');
          break;
        case 'NAV_TRAINING':
          curr.setRoute('training');
          break;
        case 'NAV_ALGORITHMS':
          curr.setRoute('algorithms');
          break;
        case 'PLAYGROUND_NEXT_SCRAMBLE':
          if (curr.route === 'playground') await curr.nextScramble();
          break;
        case 'PLAYGROUND_PREV_SCRAMBLE':
          if (curr.route === 'playground') curr.prevScramble();
          break;
        case 'PLAYGROUND_DELETE_LAST_SOLVE': {
          if (curr.route !== 'playground') break;
          const latest = curr.solves[0];
          if (latest) await curr.removeSolve(latest.id);
          break;
        }
        case 'PLAYGROUND_TOGGLE_PLUS2': {
          if (curr.route !== 'playground') break;
          const latest = curr.solves[0];
          if (latest) {
            await curr.toggleSolvePenalty(latest.id, latest.penalty === '+2' ? 'none' : '+2');
          }
          break;
        }
        case 'PLAYGROUND_TOGGLE_DNF': {
          if (curr.route !== 'playground') break;
          const latest = curr.solves[0];
          if (latest) {
            await curr.toggleSolvePenalty(latest.id, latest.penalty === 'dnf' ? 'none' : 'dnf');
          }
          break;
        }
        case 'PLAYGROUND_OPEN_ANALYSIS': {
          if (curr.route !== 'playground') break;
          const latest = curr.solves[0];
          if (latest) await curr.openSolveDetail(latest.id);
          break;
        }
        case 'PLAYGROUND_STAR_FLAGGED_CASE': {
          if (curr.route !== 'playground') break;
          const flagged = curr.lastSolveDetail?.habitFindings.find((f) => f.queuedForSrs);
          if (flagged) await curr.starFlaggedCase(flagged);
          break;
        }
        case 'PLAYGROUND_TOGGLE_INSPECTION':
          if (curr.route === 'playground') {
            await curr.saveSettingsPatch({ inspectionEnabled: !curr.settings.inspectionEnabled });
          }
          break;
        case 'PLAYGROUND_START_HABIT_DRILL':
          curr.setRoute('training');
          break;
        default:
          break;
      }
    };

    const handleEvent = (ev: SmartCubeEvent) => {
      switch (ev.type) {
        case 'STATUS': {
          const prevStatus = get().connectionStatus;
          if (ev.status === 'connected') {
            set({
              connectionStatus: 'connected',
              connectionError: null,
              unexpectedDisconnect: false,
            });
          } else if (
            ev.status === 'disconnected' &&
            prevStatus === 'connected' &&
            !intentionalDisconnectInProgress
          ) {
            activeClientUnsub?.();
            activeClientUnsub = null;
            publishLiveGyro(null);
            resetSolveClockAnchor();
            resetActiveSolveGyroFrames();
            const droppedName =
              get().lastConnectedDeviceName ?? get().deviceName ?? 'GAN i4';
            set({
              client: null,
              isMockCube: false,
              connectionStatus: 'disconnected',
              connectionError: ev.error ?? null,
              unexpectedDisconnect: true,
              batteryLevel: null,
              lastCubeMove: null,
              quaternion: null,
              gyroStraightFront: false,
              syncModalOpen: false,
            });
            get().showToast(
              `${droppedName} vừa ngắt kết nối / ngủ — bấm Kết nối lại`,
              'warning',
            );
          } else {
            set({
              connectionStatus: ev.status,
              connectionError: ev.error ?? null,
            });
          }
          break;
        }
        case 'HARDWARE':
          set({ deviceName: ev.name, lastConnectedDeviceName: ev.name });
          break;
        case 'BATTERY':
          set({ batteryLevel: ev.level });
          break;
        case 'FACELETS': {
          const curr = get();
          if (curr.timerPhase === 'solving') {
            set({ facelets: ev.facelets, lastCubeMove: null });
            if (
              curr.route === 'playground' &&
              curr.settings.cubeMode === 'smart' &&
              curr.activeTimerTrigger === 'cube' &&
              isSolved(ev.facelets)
            ) {
              resetSolveClockAnchor();
              void get().stopTimerNow(true);
            }
            break;
          }

          const activeSess = getActiveSession(curr);
          const reconciled = buildPlaygroundReconcilePatch({
            scramble: curr.scramble,
            baseTracker: curr.scrambleTracker,
            facelets: ev.facelets,
            activeSess,
            settings: curr.settings,
            connectionStatus: 'connected',
            timerPhase: curr.timerPhase,
            manualHoldReady: curr.manualHoldReady,
            allowDropFromReady: true,
          });
          set({
            facelets: ev.facelets,
            lastCubeMove: null,
            scrambleTracker: reconciled.scrambleTracker,
            scrambleProgressIdx: reconciled.scrambleProgressIdx,
            scrambleCompleted: reconciled.scrambleCompleted,
            timerPhase: reconciled.timerPhase,
            manualHoldReady: reconciled.manualHoldReady,
            ...(reconciled.inspectionElapsedSec !== undefined
              ? {
                  inspectionElapsedSec: reconciled.inspectionElapsedSec,
                  inspectionRemainingSec: reconciled.inspectionRemainingSec,
                  inspectionPenalty: reconciled.inspectionPenalty,
                }
              : {}),
          });
          if (
            reconciled.transitionedToReady &&
            curr.route === 'playground' &&
            !curr.syncModalOpen
          ) {
            playReadyBeep(curr.settings.soundEnabled && (curr.settings.readySounds || true));
            curr.showToast(
              reconciled.timerPhase === 'inspection'
                ? 'Đã khớp trạng thái scramble — bắt đầu quan sát!'
                : 'Đã khớp trạng thái scramble — xoay bất kỳ để bắt đầu!',
              'optimal',
            );
          }
          break;
        }
        case 'GYRO': {
          const curr = get();
          if (curr.settings.gyroEnabled) {
            publishLiveGyro(ev.quaternion);
            if (curr.timerPhase === 'solving' && curr.timerStartHostMs !== null) {
              const tMs =
                ev.solveOffsetMs !== undefined
                  ? ev.solveOffsetMs
                  : performance.now() - curr.timerStartHostMs;
              pushActiveSolveGyroFrame(tMs, ev.quaternion, ev.solveOffsetMs !== undefined);
            }
          }
          break;
        }
        case 'MOVE': {
          const curr = get();
          const nextFacelets = applyMove(curr.facelets, ev.move);
          recordLiveMove(curr.facelets, ev.move, nextFacelets);
          set({ facelets: nextFacelets, lastCubeMove: ev.move });

          if (curr.testerModalOpen) {
            for (const fn of curr.externalMoveListeners) {
              fn(ev);
            }
            return;
          }

          if (curr.settings.cubeMode === 'regular') {
            return;
          }

          const gestureCtx = getCurrentGestureContext(curr.route, curr.timerPhase);
          const gestureFace: FaceChar =
            curr.route === 'training' ? (mapMoveZ2(ev.face)[0] as FaceChar) : ev.face;
          const hasActiveSuggestion =
            curr.route === 'playground' &&
            curr.timerPhase !== 'solving' &&
            curr.postSolveSuggestions.length > 0;
          const hasTrainingResult =
            curr.route === 'training' && isTrainingResult4xActive();
          const forceEmit4x: GestureId4[] | undefined = curr.syncModalOpen
            ? ['U4', 'D4', 'L4']
            : hasActiveSuggestion
              ? ['R4', 'L4']
              : hasTrainingResult
                ? ['F4', 'R4']
                : undefined;
          const trigger = curr.gestureDetector.pushMove(
            {
              face: gestureFace,
              direction: ev.direction,
              timestampMs: ev.hostTimestampMs,
            },
            gestureCtx,
            forceEmit4x ? { forceEmit4x } : undefined,
          );

          if (trigger) {
            if (curr.syncModalOpen) {
              if (trigger.gesture === 'U4') {
                curr.confirmSyncCorrect();
                return;
              }
              if (trigger.gesture === 'D4') {
                void curr.markCubeSolvedAndCloseSync();
                return;
              }
              if (trigger.gesture === 'L4') {
                playGestureTick(curr.settings.soundEnabled);
                set({ syncModalOpen: false });
                return;
              }
            }

            const activeSess = getActiveSession(curr);
            if (
              curr.route === 'playground' &&
              activeSess?.scrambleType === 'hand' &&
              curr.settings.handScrambleF4Finish &&
              trigger.gesture === 'F8' &&
              (curr.timerPhase === 'idle' || curr.timerPhase === 'finished')
            ) {
              curr.finishHandScramble();
              return;
            }

            const settlePlaygroundGestureTracker = () => {
              if (
                curr.route === 'playground' &&
                (curr.timerPhase === 'idle' || curr.timerPhase === 'finished') &&
                activeSess?.scrambleType !== 'hand'
              ) {
                if (isSolved(nextFacelets)) {
                  set({
                    scrambleTracker: createScrambleTracker(curr.scramble),
                    scrambleProgressIdx: 0,
                    scrambleCompleted: false,
                  });
                } else {
                  const settled = advanceScrambleTracker(
                    curr.scrambleTracker,
                    ev.move,
                    nextFacelets,
                  );
                  set({
                    scrambleTracker: settled,
                    scrambleProgressIdx: settled.tokenIdx,
                    scrambleCompleted: settled.completed,
                  });
                }
              }
            };

            if (hasTrainingResult) {
              if (trigger.gesture === 'F4') {
                playGestureTick(curr.settings.soundEnabled);
                for (const fn of curr.externalGestureListeners) {
                  fn({ ...trigger, action: 'TRAINING_REPEAT_CASE' });
                }
                return;
              }
              if (trigger.gesture === 'R4') {
                playGestureTick(curr.settings.soundEnabled);
                for (const fn of curr.externalGestureListeners) {
                  fn({ ...trigger, action: 'TRAINING_NEXT_CASE' });
                }
                return;
              }
            }

            if (hasActiveSuggestion) {
              if (trigger.gesture === 'L4') {
                playGestureTick(curr.settings.soundEnabled);
                settlePlaygroundGestureTracker();
                curr.dismissTopSuggestion();
                return;
              }
              if (trigger.gesture === 'R4') {
                playGestureTick(curr.settings.soundEnabled);
                settlePlaygroundGestureTracker();
                for (const fn of curr.externalGestureListeners) {
                  fn(trigger);
                }
                return;
              }
            }

            settlePlaygroundGestureTracker();
            if (
              curr.route === 'training' &&
              (trigger.action === 'RESET_GYRO' ||
                trigger.action === 'TRAINING_TOGGLE_HINT' ||
                trigger.action === 'TRAINING_TOGGLE_STAR')
            ) {
              for (const fn of curr.externalMoveListeners) {
                fn(ev);
              }
            }

            void handleGestureTrigger(trigger);
            if (trigger.action === 'PLAYGROUND_ABORT_SOLVE' || curr.timerPhase !== 'solving') {
              return;
            }
          }

          if (curr.syncModalOpen) {
            return;
          }

          if (curr.route !== 'playground') {
            for (const fn of curr.externalMoveListeners) {
              fn(ev);
            }
            return;
          }

          if (isStoppingSolveActive()) {
            if (curr.settings.autoPenalizeOverturns) {
              recordOverturnDuringStop(Date.now());
            }
            return;
          }

          if (
            curr.timerPhase === 'finished' &&
            curr.settings.autoPenalizeOverturns &&
            curr.lastSolveId &&
            curr.lastSolveCompletedAtMs !== null &&
            Date.now() - curr.lastSolveCompletedAtMs <= 500
          ) {
            const recentSolve = curr.solves.find((s) => s.id === curr.lastSolveId);
            if (recentSolve) {
              if (recentSolve.penalty === 'none') {
                set({
                  solves: curr.solves.map((s) =>
                    s.id === recentSolve.id ? { ...s, penalty: '+2' } : s,
                  ),
                });
                void curr.toggleSolvePenalty(recentSolve.id, '+2');
              }
              return;
            }
          }

          const isSolvingMove = curr.timerPhase === 'solving';
          const isStartingMove =
            (curr.timerPhase === 'ready' && !curr.manualHoldReady) ||
            curr.timerPhase === 'inspection';
          const preciseTimestampMs =
            isSolvingMove || isStartingMove
              ? resolvePreciseMoveTimestampMs(
                  ev.hostTimestampMs,
                  ev.cubeTimestampMs,
                  isStartingMove,
                )
              : ev.hostTimestampMs;
          const timedMove: TimedMove = {
            move: ev.move,
            timestampMs: preciseTimestampMs,
          };

          if (isSolvingMove) {
            const nextMoves = [...curr.activeSolveMoves, timedMove];
            set({ activeSolveMoves: nextMoves });
            if (curr.activeTimerTrigger === 'cube' && isSolved(nextFacelets)) {
              resetSolveClockAnchor();
              void curr.stopTimerNow(true);
            }
            return;
          }

          const activeSess = getActiveSession(curr);
          if (
            (curr.timerPhase === 'idle' || curr.timerPhase === 'finished') &&
            activeSess?.scrambleType !== 'hand'
          ) {
            const nextTracker = advanceScrambleTracker(
              curr.scrambleTracker,
              ev.move,
              nextFacelets,
            );
            const useInspection =
              activeSess?.inspectionEnabled ?? curr.settings.inspectionEnabled;

            if (nextTracker.completed) {
              set({
                scrambleTracker: nextTracker,
                scrambleProgressIdx: nextTracker.tokens.length,
                scrambleCompleted: true,
                manualHoldReady: false,
                timerPhase: useInspection ? 'inspection' : 'ready',
                inspectionElapsedSec: 0,
                inspectionRemainingSec: 15,
                inspectionPenalty: 'none',
              });
              playReadyBeep(curr.settings.soundEnabled && (curr.settings.readySounds || true));
              curr.showToast(
                useInspection
                  ? 'Scramble xong — bắt đầu quan sát!'
                  : 'Scramble xong — xoay bất kỳ để bắt đầu!',
                'optimal',
              );
              return;
            }

            set({
              scrambleTracker: nextTracker,
              scrambleProgressIdx: nextTracker.tokenIdx,
              scrambleCompleted: false,
            });
          } else if (isStartingMove) {
            curr.startTimerNow(true, timedMove);
            if (isSolved(nextFacelets)) {
              resetSolveClockAnchor();
              void get().stopTimerNow(true);
            }
          }
          break;
        }
      }
    };

    activeClientUnsub = client.subscribe(handleEvent);
    set({
      client,
      isMockCube: useMock,
      connectionError: null,
      unexpectedDisconnect: false,
      lastConnectedWasMock: useMock,
    });

    try {
      await client.connect();
      if (get().settings.cubeMode !== 'smart') {
        await get().saveSettingsPatch({ cubeMode: 'smart' });
      }
      if (!useMock) {
        set({ syncModalOpen: true });
      } else if (get().route === 'training') {
        client.resetGyro('D');
      }
      get().showToast(
        useMock
          ? 'Đã bật GAN i4 Mock (chế độ test)'
          : `Đã kết nối ${client.getDeviceInfo()?.name ?? 'GAN i4'}`,
        'optimal',
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Kết nối thất bại';
      set({ connectionError: msg, connectionStatus: 'error' });
      get().showToast(msg, 'danger');
    }
  },

  reconnectSmartCube: async () => {
    const useMock = get().lastConnectedWasMock;
    await get().connectSmartCube(useMock);
  },

  dismissUnexpectedDisconnect: () => set({ unexpectedDisconnect: false }),

  disconnectSmartCube: async () => {
    intentionalDisconnectInProgress = true;
    try {
      activeClientUnsub?.();
      activeClientUnsub = null;
      const client = get().client;
      if (client) {
        await client.disconnect();
      }
    } finally {
      intentionalDisconnectInProgress = false;
    }
    publishLiveGyro(null);
    resetSolveClockAnchor();
    resetActiveSolveGyroFrames();
    consumeStoppingSolveOverturn();
    set({
      client: null,
      isMockCube: false,
      connectionStatus: 'disconnected',
      connectionError: null,
      unexpectedDisconnect: false,
      deviceName: null,
      batteryLevel: null,
      lastCubeMove: null,
      quaternion: null,
      gyroStraightFront: false,
      syncModalOpen: false,
    });
  },

  resetCubeState: async () => {
    const client = get().client;
    if (client) {
      await client.resetCube();
    } else {
      set({ facelets: SOLVED_FACELETS, lastCubeMove: null });
    }
    const curr = get();
    set({
      scrambleTracker: createScrambleTracker(curr.scramble),
      scrambleProgressIdx: 0,
      scrambleCompleted: false,
      ...(curr.timerPhase === 'ready' || curr.timerPhase === 'inspection'
        ? {
            timerPhase: 'idle' as const,
            inspectionElapsedSec: 0,
            inspectionRemainingSec: 15,
            inspectionPenalty: 'none' as const,
          }
        : {}),
    });
  },

  resetGyro: (options) => {
    const curr = get();
    const isTraining = curr.route === 'training';
    const align = options?.alignFrontGreenUpWhite ?? true;
    const referenceTop: 'U' | 'D' = isTraining ? 'D' : 'U';
    curr.client?.resetGyro(referenceTop);
    if (align) {
      if (isTraining) {
        publishLiveGyro(SCREEN_Z2_QUAT);
        set({
          quaternion: SCREEN_Z2_QUAT,
          gyroStraightFront: true,
        });
        curr.showToast(
          'Đã reset Gyro — Mặt trên Vàng (U) · Mặt trước Xanh lá (F)',
          'optimal',
        );
      } else {
        const currSettings = curr.settings;
        const needsTopFacePatch = currSettings.topFace !== 'U';
        const nextSettings = needsTopFacePatch
          ? { ...currSettings, topFace: 'U' as const }
          : currSettings;
        publishLiveGyro([0, 0, 0, 1]);
        set({
          quaternion: [0, 0, 0, 1],
          gyroStraightFront: true,
          settings: nextSettings,
        });
        if (needsTopFacePatch) {
          void updateSettings(curr.db, { topFace: 'U' }).catch(() => {});
        }
        curr.showToast(
          'Đã reset Gyro — Mặt trước Xanh lá · Mặt trên Trắng',
          'optimal',
        );
      }
    }
  },

  registerMoveListener: (fn) => {
    get().externalMoveListeners.add(fn);
    return () => {
      get().externalMoveListeners.delete(fn);
    };
  },

  registerGestureListener: (fn) => {
    get().externalGestureListeners.add(fn);
    return () => {
      get().externalGestureListeners.delete(fn);
    };
  },
});
