export type SoundEffectKind = 'milestone' | 'achievement' | 'daily_challenge';

export interface ChimeNote {
  freqHz: number;
  delaySec: number;
  durationSec: number;
  gain: number;
  waveform: OscillatorType;
}

export const SOUND_EFFECTS_STORAGE_KEY = 'qvn_sound_effects';

export const CHIME_PRESETS: Record<SoundEffectKind, ChimeNote[]> = {
  milestone: [
    { freqHz: 523.25, delaySec: 0, durationSec: 0.16, gain: 0.045, waveform: 'sine' }, // C5
    { freqHz: 659.25, delaySec: 0.09, durationSec: 0.24, gain: 0.05, waveform: 'sine' }, // E5
  ],
  achievement: [
    { freqHz: 523.25, delaySec: 0, durationSec: 0.14, gain: 0.045, waveform: 'triangle' }, // C5
    { freqHz: 659.25, delaySec: 0.08, durationSec: 0.14, gain: 0.045, waveform: 'triangle' }, // E5
    { freqHz: 783.99, delaySec: 0.16, durationSec: 0.18, gain: 0.05, waveform: 'sine' }, // G5
    { freqHz: 1046.5, delaySec: 0.25, durationSec: 0.34, gain: 0.045, waveform: 'sine' }, // C6
  ],
  daily_challenge: [
    { freqHz: 587.33, delaySec: 0, durationSec: 0.14, gain: 0.045, waveform: 'sine' }, // D5
    { freqHz: 739.99, delaySec: 0.08, durationSec: 0.14, gain: 0.045, waveform: 'sine' }, // F#5
    { freqHz: 880.0, delaySec: 0.17, durationSec: 0.28, gain: 0.05, waveform: 'sine' }, // A5
  ],
};

let sharedAudioCtx: AudioContext | null = null;
let lastPlayedAtMs = 0;

export function getSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(SOUND_EFFECTS_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_EFFECTS_STORAGE_KEY, String(Boolean(enabled)));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = win.AudioContext || win.webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  const ctx = sharedAudioCtx;
  if (!ctx) return null;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

/**
 * Plays a subtle synthesized chime via Web Audio API without external audio file dependencies.
 * Gracefully no-ops in headless/muted environments or before user gesture unlock.
 */
export function playChime(
  kind: SoundEffectKind,
  options?: { force?: boolean; minIntervalMs?: number; nowMs?: number },
): boolean {
  const respectPref = !options?.force;
  if (respectPref && !getSoundEnabled()) return false;

  const nowMs = options?.nowMs ?? Date.now();
  const minInterval = options?.minIntervalMs ?? 350;
  if (nowMs - lastPlayedAtMs < minInterval) {
    return false;
  }

  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  const notes = CHIME_PRESETS[kind];
  if (!notes || notes.length === 0) return false;

  try {
    const baseTime = ctx.currentTime + 0.01;
    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = note.waveform;
      osc.frequency.setValueAtTime(note.freqHz, baseTime + note.delaySec);

      gainNode.gain.setValueAtTime(0.0001, baseTime + note.delaySec);
      gainNode.gain.linearRampToValueAtTime(note.gain, baseTime + note.delaySec + 0.02);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, baseTime + note.delaySec + note.durationSec);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(baseTime + note.delaySec);
      osc.stop(baseTime + note.delaySec + note.durationSec + 0.02);
    }
    lastPlayedAtMs = nowMs;
    return true;
  } catch {
    return false;
  }
}
