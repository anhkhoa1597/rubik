let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freqHz: number, durationMs: number, gainPeak = 0.08, type: OscillatorType = 'sine'): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqHz, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationMs / 1000 + 0.02);
}

export function playReadyBeep(enabled: boolean): void {
  if (!enabled) return;
  playTone(880, 90, 0.07);
}

export function playInspectionWarning(enabled: boolean, mark: 8 | 12): void {
  if (!enabled) return;
  if (mark === 8) {
    playTone(660, 120, 0.09, 'triangle');
  } else {
    playTone(520, 110, 0.1, 'sawtooth');
    window.setTimeout(() => playTone(520, 110, 0.1, 'sawtooth'), 150);
  }
}

export function playSolvedChime(enabled: boolean): void {
  if (!enabled) return;
  playTone(659.25, 100, 0.07);
  window.setTimeout(() => playTone(987.77, 160, 0.08), 85);
}

export function playAbortCue(enabled: boolean): void {
  if (!enabled) return;
  playTone(320, 140, 0.1, 'sawtooth');
  window.setTimeout(() => playTone(220, 180, 0.1, 'sawtooth'), 130);
}

export function playGestureTick(enabled: boolean): void {
  if (!enabled) return;
  playTone(1046.5, 55, 0.05);
}
