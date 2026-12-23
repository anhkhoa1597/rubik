import { type FaceChar } from '../cube-engine';
import { mergeGestureConfig } from './defaults';
import {
  type GestureConfig,
  type GestureContext,
  type GestureId4,
  type GestureId8,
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

  pushMove(
    input: GestureMoveInput,
    context: GestureContext,
    options?: { forceEmit4x?: GestureId4[] },
  ): GestureTrigger | null {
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

    // SyncCubeModal initial-connection exception: allow explicit 4x gestures (U4/D4/L4)
    if (options?.forceEmit4x && options.forceEmit4x.length > 0 && context !== 'playground-solving') {
      const cutoff4 = timestampMs - Math.min(this.config.windowMs, 2200);
      const count4 = this.run.timestamps.filter((t) => t >= cutoff4).length;
      if (count4 >= 4) {
        const gesture4: GestureId4 = `${face}4`;
        if (options.forceEmit4x.includes(gesture4)) {
          this.run = null;
          this.cooldownUntilMs = timestampMs + this.config.cooldownMs;
          return {
            gesture: gesture4,
            action: 'NONE',
            context,
            timestampMs,
          };
        }
      }
    }

    // Active Playground solve: ALL gestures except U8 are strictly locked.
    // ONLY 8 consecutive same-direction U quarter-turns (8× U or 8× U') abort the running timer.
    if (context === 'playground-solving') {
      const cutoffAbort = timestampMs - this.config.abortWindowMs;
      const countAbort = this.run.timestamps.filter((t) => t >= cutoffAbort).length;
      if (face === 'U' && countAbort >= 8) {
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

    // Outside active solve: ALL gestures require 8 consecutive same-direction turns (8×).
    const cutoff8 = timestampMs - this.config.windowMs;
    const count8 = this.run.timestamps.filter((t) => t >= cutoff8).length;
    if (count8 < 8) {
      return null;
    }

    // Fixed global 8x reset gestures: U8 -> RESET_GYRO, D8 -> RESET_CUBE
    if (face === 'U') {
      this.run = null;
      this.cooldownUntilMs = timestampMs + Math.max(this.config.cooldownMs, 600);
      return {
        gesture: 'U8',
        action: 'RESET_GYRO',
        context,
        timestampMs,
      };
    }
    if (face === 'D') {
      this.run = null;
      this.cooldownUntilMs = timestampMs + Math.max(this.config.cooldownMs, 600);
      return {
        gesture: 'D8',
        action: 'RESET_CUBE',
        context,
        timestampMs,
      };
    }

    // Side faces (R8, L8, F8, B8): trigger mapped 8x gestures
    const gesture8: GestureId8 = `${face}8`;
    const action = this.config.maps[context][gesture8];
    if (action && action !== 'NONE') {
      this.run = null;
      this.cooldownUntilMs = timestampMs + Math.max(this.config.cooldownMs, 600);
      return {
        gesture: gesture8,
        action,
        context,
        timestampMs,
      };
    }

    return null;
  }
}
