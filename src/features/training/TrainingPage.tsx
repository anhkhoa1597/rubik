import { useEffect } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import { ActiveDrillView } from './ActiveDrillView';
import { DeckSelector } from './DeckSelector';
import { useTrainingStore } from './useTrainingStore';

export function TrainingPage() {
  const sessionActive = useTrainingStore((s) => s.sessionActive);
  const hydrate = useTrainingStore((s) => s.hydrate);
  const processPhysicalCubeMove = useTrainingStore((s) => s.processPhysicalCubeMove);
  const nextCase = useTrainingStore((s) => s.nextCase);
  const repeatCase = useTrainingStore((s) => s.repeatCase);
  const retrySetup = useTrainingStore((s) => s.retrySetup);
  const toggleHint = useTrainingStore((s) => s.toggleHint);
  const toggleCurrentStar = useTrainingStore((s) => s.toggleCurrentStar);
  const switchMode = useTrainingStore((s) => s.switchMode);
  const overrideRating = useTrainingStore((s) => s.overrideRating);
  const startSession = useTrainingStore((s) => s.startSession);
  const exitSession = useTrainingStore((s) => s.exitSession);

  const registerMoveListener = useAppStore((s) => s.registerMoveListener);
  const registerGestureListener = useAppStore((s) => s.registerGestureListener);
  const registerBackHandler = useAppStore((s) => s.registerBackHandler);
  const setRoute = useAppStore((s) => s.setRoute);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Fixed [L4] back handler: exit active drill session (and jump straight back to origin page if launched via Luyện ngay [R4])
  useEffect(() => {
    return registerBackHandler(() => {
      const ts = useTrainingStore.getState();
      if (!ts.sessionActive) return false;
      const returnRoute = ts.returnRouteOnExit;
      exitSession();
      if (returnRoute && returnRoute !== 'training') {
        setRoute(returnRoute, { isBack: true });
      }
      return true;
    });
  }, [registerBackHandler, exitSession, setRoute]);

  // Wire GAN i4 moves & 6 clockwise hands-free gestures while on Training page
  // Real GAN i4 moves are mapped via z2 into White-bottom / Yellow-top / Green-front CFOP orientation
  useEffect(() => {
    const unsubMove = registerMoveListener((ev) => {
      const facelets = useAppStore.getState().facelets;
      void processPhysicalCubeMove(ev.move, facelets, ev.hostTimestampMs, ev.cubeTimestampMs);
    });

    const unsubGesture = registerGestureListener((trigger) => {
      switch (trigger.action) {
        case 'TRAINING_START_PAUSE':
          if (useTrainingStore.getState().sessionActive) exitSession();
          else void startSession();
          break;
        case 'TRAINING_RETRY_SETUP':
          retrySetup();
          break;
        case 'TRAINING_NEXT_CASE':
          nextCase();
          break;
        case 'TRAINING_REPEAT_CASE':
          repeatCase();
          break;
        case 'TRAINING_TOGGLE_HINT':
          toggleHint();
          break;
        case 'TRAINING_TOGGLE_STAR':
          void toggleCurrentStar();
          break;
        case 'TRAINING_SWITCH_MODE':
          switchMode();
          break;
        case 'TRAINING_SRS_EASY':
          void overrideRating(4);
          break;
        case 'TRAINING_SRS_AGAIN':
          void overrideRating(1);
          break;
        default:
          break;
      }
    });

    return () => {
      unsubMove();
      unsubGesture();
    };
  }, [
    registerMoveListener,
    registerGestureListener,
    processPhysicalCubeMove,
    nextCase,
    repeatCase,
    retrySetup,
    toggleHint,
    toggleCurrentStar,
    switchMode,
    overrideRating,
    startSession,
    exitSession,
  ]);

  return sessionActive ? <ActiveDrillView /> : <DeckSelector />;
}
