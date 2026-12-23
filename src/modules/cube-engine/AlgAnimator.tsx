import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import { formatAlg, formatMove, invertAlg, parseAlg } from './alg';
import { Cube3D } from './Cube3D';
import { SOLVED_FACELETS, applyAlg, applyBaseMove, type FaceChar } from './state';

export interface AlgAnimatorProps {
  alg: string;
  setup?: string;
  topFace?: FaceChar;
  size?: number;
  maskedIndices?: ReadonlySet<number>;
}

const SPEED_OPTIONS = [0.5, 1, 1.5, 2] as const;

export function AlgAnimator({
  alg,
  setup,
  topFace = 'D',
  size = 190,
  maskedIndices,
}: AlgAnimatorProps) {
  const tokens = useMemo(() => {
    try {
      return parseAlg(alg);
    } catch {
      return [];
    }
  }, [alg]);

  const states = useMemo(() => {
    const effectiveSetup = setup ?? formatAlg(invertAlg(tokens));
    const startState = effectiveSetup ? applyAlg(SOLVED_FACELETS, effectiveSetup) : SOLVED_FACELETS;
    const timeline: string[] = [startState];
    let curr = startState;
    for (const token of tokens) {
      curr = applyBaseMove(curr, token.base, token.amount);
      timeline.push(curr);
    }
    return timeline;
  }, [setup, tokens]);

  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(1); // default 1x

  // Reset timeline cleanly whenever alg or setup changes
  useEffect(() => {
    setStep(0);
    setPlaying(false);
  }, [alg, setup]);

  const speed = SPEED_OPTIONS[speedIdx] ?? 1;

  useEffect(() => {
    if (!playing) return;
    if (step >= tokens.length) {
      setPlaying(false);
      return;
    }
    const intervalMs = Math.round(550 / speed);
    const id = window.setTimeout(() => {
      setStep((s) => {
        const next = Math.min(s + 1, tokens.length);
        if (next >= tokens.length) setPlaying(false);
        return next;
      });
    }, intervalMs);
    return () => window.clearTimeout(id);
  }, [playing, step, tokens.length, speed]);

  const handleTogglePlay = () => {
    if (tokens.length === 0) return;
    if (step >= tokens.length) {
      setStep(0);
      setPlaying(true);
    } else {
      setPlaying((p) => !p);
    }
  };

  const currentFacelets = states[step] ?? SOLVED_FACELETS;

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <Cube3D
        facelets={currentFacelets}
        size={size}
        topFace={topFace}
        maskedIndices={maskedIndices}
      />

      {/* Interactive move strip */}
      <div
        className="flex flex-wrap items-center justify-center gap-1.5 px-2 max-w-full"
        aria-label="Các bước công thức"
      >
        {tokens.map((tok, i) => {
          const isDone = i < step;
          const isCurrent = i === step - 1;
          return (
            <button
              key={`${i}-${tok.base}-${tok.amount}`}
              type="button"
              onClick={() => {
                setPlaying(false);
                setStep(i + 1);
              }}
              className={`font-mono-tabular px-2 py-1 text-sm rounded-md transition-colors cursor-pointer ${
                isCurrent
                  ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold'
                  : isDone
                    ? 'bg-[var(--color-optimal)]/15 text-[var(--color-optimal)]'
                    : 'bg-[var(--color-surface-elevated)] text-[var(--color-foreground)] hover:bg-[var(--color-muted)]'
              }`}
            >
              {formatMove(tok)}
            </button>
          );
        })}
      </div>

      {/* Controls (44x44px touch targets) */}
      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            setStep(0);
          }}
          aria-label="Đặt lại bước đầu"
          className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] text-[var(--color-foreground)] transition-colors cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            setStep((s) => Math.max(0, s - 1));
          }}
          disabled={step === 0}
          aria-label="Bước trước"
          className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] disabled:opacity-40 text-[var(--color-foreground)] transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={handleTogglePlay}
          aria-label={playing ? 'Tạm dừng' : 'Phát mô phỏng'}
          className="min-h-11 min-w-12 px-4 inline-flex items-center justify-center rounded-lg bg-[var(--color-accent)] text-[var(--color-on-accent)] font-medium hover:brightness-110 transition-all cursor-pointer"
        >
          {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            setStep((s) => Math.min(tokens.length, s + 1));
          }}
          disabled={step >= tokens.length}
          aria-label="Bước tiếp theo"
          className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] disabled:opacity-40 text-[var(--color-foreground)] transition-colors cursor-pointer"
        >
          <ChevronRight className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => setSpeedIdx((i) => (i + 1) % SPEED_OPTIONS.length)}
          aria-label="Đổi tốc độ mô phỏng"
          className="min-h-11 min-w-11 px-2.5 font-mono-tabular text-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-elevated)] text-[var(--color-muted-foreground)] transition-colors cursor-pointer"
        >
          {speed}x
        </button>
      </div>

      <p
        data-testid="animator-step"
        className="font-mono-tabular text-xs text-[var(--color-muted-foreground)]"
      >
        {step} / {tokens.length}
      </p>
    </div>
  );
}
