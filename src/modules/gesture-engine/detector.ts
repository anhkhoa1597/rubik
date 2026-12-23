import { type FaceChar } from '../cube-engine';
import { mergeGestureConfig } from './defaults';
import {
  type GestureConfig,
  type GestureContext,
  type GestureId4,
  type GestureMoveInput,
  type GestureTrigger,
  type PartialGestureConfig,
} from './types';

interface RunState {
  face: FaceChar;
  direction: 1 | -1;
  timestamps: number[];
}

export class GestureDetector {
  private config: GestureConfig;
  private run: RunState | null = null;
  private cooldownUntilMs = 0;

  constructor(config?: PartialGestureConfig) {
    this.config = mergeGestureConfig(config);
  }

  updateConfig(config: PartialGestureConfig): void {
    this.config = mergeGestureConfig({
      ...this.config,
      ...config,
      maps: {
        ...this.config.maps,
        ...config.maps,
      },
    });
  }

  getConfig(): GestureConfig {
    return this.config;
  }

  /**
   * Call on context switches (especially when Playground timer enters SOLVING)
   * so prior moves cannot bridge across states into a false U8 or 4x gesture.
   */
  reset(): void {
    this.run = null;
    this.cooldownUntilMs = 0;
  }

  pushMove(input: GestureMoveInput, context: GestureContext): GestureTrigger | null {
    if (!this.config.enabled) return null;
    const { face, direction, timestampMs } = input;

    if (timestampMs < this.cooldownUntilMs) {
      return null;
    }

    const maxWindow = Math.max(this.config.windowMs, this.config.abortWindowMs);

    // Track consecutive same-face, same-direction turns (both CW and CCW trigger the same gesture).
    // Mixing CW and CCW on the same face resets the streak so accidental wiggles never fire.
    if (!this.run || this.run.face !== face || this.run.direction !== direction) {
      this.run = { face, direction, timestamps: [timestampMs] };
    } else {
      const cutoff = timestampMs - maxWindow;
      const retained = this.run.timestamps.filter((t) => t >= cutoff);
      retained.push(timestampMs);
      this.run = { face, direction, timestamps: retained };
    }

    const cutoff8 = timestampMs - this.config.abortWindowMs;
    const count8 = this.run.timestamps.filter((t) => t >= cutoff8).length;

    // Active Playground solve: ALL 4x gestures and D8 are strictly locked.
    // ONLY 8 consecutive same-direction U quarter-turns (8× U or 8× U') abort the running timer.
    if (context === 'playground-solving') {
      if (face === 'U' && count8 >= 8) {
        this.run = null;
        this.cooldownUntilMs = timestampMs + Math.max(this.config.cooldownMs, 600);
        return {
          gesture: 'U8',
          action: 'PLAYGROUND_ABORT_SOLVE',
          context,
          timestampMs,
        };
      }
      return null;
    }

    // Outside active solve: fixed 8x reset gestures (prevents accidental 4x resets!)
    // U8 (8× U or U') -> RESET_GYRO, D8 (8× D or D') -> RESET_CUBE
    if (face === 'U' && count8 >= 8) {
      this.run = null;
      this.cooldownUntilMs = timestampMs + Math.max(this.config.cooldownMs, 600);
      return {
        gesture: 'U8',
        action: 'RESET_GYRO',
        context,
        timestampMs,
      };
    }
    if (face === 'D' && count8 >= 8) {
      this.run = null;
      this.cooldownUntilMs = timestampMs + Math.max(this.config.cooldownMs, 600);
      return {
        gesture: 'D8',
        action: 'RESET_CUBE',
        context,
        timestampMs,
      };
    }

    // Idle / Training / Algorithms contexts: trigger mapped 4x gestures (skip when action === 'NONE'
    // so unmapped U4/D4 never truncate an in-progress U8/D8 8-turn streak!)
    const cutoff4 = timestampMs - this.config.windowMs;
    const count4 = this.run.timestamps.filter((t) => t >= cutoff4).length;
    if (count4 >= 4) {
      const gesture: GestureId4 = `${face}4`;
      const action = this.config.maps[context][gesture];
      if (action && action !== 'NONE') {
        this.run = null;
        this.cooldownUntilMs = timestampMs + this.config.cooldownMs;
        return {
          gesture,
          action,
          context,
          timestampMs,
        };
      }
    }

    return null;
  }
}
