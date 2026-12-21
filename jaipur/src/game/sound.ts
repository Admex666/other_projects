/** Lightweight Web Audio API sound effects for Jaipur (no external audio files required). */

let audioCtx: AudioContext | null = null;
const MUTE_KEY = 'jaipur_muted';

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function isMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore
  }
}

function playTone(
  freq: number,
  duration: number,
  delay = 0,
  type: OscillatorType = 'sine',
  gainPeak = 0.12,
) {
  if (isMuted()) return;
  const ctx = getCtx();
  if (!ctx) return;

  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export function playTurnChime(): void {
  playTone(523.25, 0.16, 0, 'triangle', 0.14); // C5
  playTone(659.25, 0.18, 0.09, 'triangle', 0.14); // E5
  playTone(783.99, 0.28, 0.18, 'triangle', 0.12); // G5
}

export function playCardSound(): void {
  playTone(280, 0.09, 0, 'sine', 0.08);
  playTone(360, 0.08, 0.03, 'triangle', 0.06);
}

export function playTokenSound(): void {
  playTone(880, 0.12, 0, 'sine', 0.11);
  playTone(1174.66, 0.18, 0.07, 'sine', 0.11);
}

export function playRoundEndSound(): void {
  playTone(523.25, 0.22, 0, 'triangle', 0.12);
  playTone(659.25, 0.22, 0.1, 'triangle', 0.12);
  playTone(783.99, 0.22, 0.2, 'triangle', 0.12);
  playTone(1046.5, 0.45, 0.3, 'triangle', 0.14);
}
