/** Chiptune effects as plain note lists: easy to test, and played with the Web Audio API in the browser. */

export type Wave = 'square' | 'triangle' | 'sawtooth';

export interface Note {
  /** Seconds after the sound starts. */
  at: number;
  freq: number;
  /** Optional end frequency for a slide. */
  slideTo?: number;
  dur: number;
  wave: Wave;
  /** 0 to 1, before the master volume. */
  vol: number;
}

export type Sfx = 'click' | 'confirm' | 'touchdown' | 'error';

const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5;

export const SFX: Record<Sfx, Note[]> = {
  click: [{ at: 0, freq: 880, slideTo: 1320, dur: 0.05, wave: 'square', vol: 0.5 }],
  confirm: [
    { at: 0, freq: E5, dur: 0.07, wave: 'square', vol: 0.5 },
    { at: 0.07, freq: C6, dur: 0.14, wave: 'square', vol: 0.5 },
  ],
  touchdown: [
    { at: 0.0, freq: C5, dur: 0.09, wave: 'square', vol: 0.55 },
    { at: 0.1, freq: E5, dur: 0.09, wave: 'square', vol: 0.55 },
    { at: 0.2, freq: G5, dur: 0.09, wave: 'square', vol: 0.55 },
    { at: 0.3, freq: C6, dur: 0.55, wave: 'square', vol: 0.55 },
    { at: 0.3, freq: G5, dur: 0.55, wave: 'triangle', vol: 0.45 },
    { at: 0.3, freq: E5, dur: 0.55, wave: 'triangle', vol: 0.45 },
  ],
  error: [{ at: 0, freq: 160, slideTo: 80, dur: 0.28, wave: 'sawtooth', vol: 0.5 }],
};

export const MASTER_VOLUME = 0.07;

export const sfxDuration = (s: Sfx): number => Math.max(...SFX[s].map((n) => n.at + n.dur));

/** Plays one effect. Safe to call anywhere: it does nothing if the browser has no Web Audio. */
let ctx: AudioContext | null = null;
export function playSfx(kind: Sfx): void {
  try {
    const AC: typeof AudioContext | undefined = typeof window === 'undefined' ? undefined : window.AudioContext ?? (window as any).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime + 0.01;
    for (const n of SFX[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.wave;
      osc.frequency.setValueAtTime(n.freq, t0 + n.at);
      if (n.slideTo) osc.frequency.linearRampToValueAtTime(n.slideTo, t0 + n.at + n.dur);
      const peak = n.vol * MASTER_VOLUME;
      gain.gain.setValueAtTime(0.0001, t0 + n.at);
      gain.gain.linearRampToValueAtTime(peak, t0 + n.at + 0.005);
      gain.gain.setValueAtTime(peak, t0 + n.at + Math.max(0.01, n.dur - 0.03));
      gain.gain.linearRampToValueAtTime(0.0001, t0 + n.at + n.dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + n.at);
      osc.stop(t0 + n.at + n.dur + 0.02);
    }
  } catch {
    /* audio is a nicety; never break the page over it */
  }
}
