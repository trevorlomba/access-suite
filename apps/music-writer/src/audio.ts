import { frequency } from './music';
import { STEPS_PER_BEAT, totalSteps, type Song } from './song';

type Ctor = typeof AudioContext;

function audioCtor(): Ctor | undefined {
  const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  return w.AudioContext ?? w.webkitAudioContext;
}

export function audioSupported(): boolean {
  return typeof window !== 'undefined' && !!audioCtor();
}

/** Kept low on purpose: a sudden loud sound is a real problem for some users. */
const MASTER_VOLUME = 0.22;

/**
 * A small built-in synth: no samples to download, no network. The context is
 * created on the first user action, as browsers require, so nothing ever
 * plays on page load.
 */
export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  private ensure(): AudioContext | null {
    if (!this.ctx) {
      const C = audioCtor();
      if (!C) return null;
      this.ctx = new C();
    }
    if (!this.master) {
      this.master = this.ctx.createGain();
      this.master.gain.value = MASTER_VOLUME;
      this.master.connect(this.ctx.destination);
    }
    void this.ctx.resume?.();
    return this.ctx;
  }

  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Schedule one note `delay` seconds from now. */
  note(pitch: number, delay: number, seconds: number): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = frequency(pitch);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.6, t + 0.015);
    env.gain.setTargetAtTime(0.35, t + 0.05, 0.1);
    const release = t + Math.max(0.08, seconds - 0.02);
    env.gain.setTargetAtTime(0, release, 0.04);
    osc.connect(env).connect(this.master);
    osc.start(t);
    osc.stop(release + 0.3);
  }

  /** Silence everything at once, including notes already scheduled. */
  stop(): void {
    if (!this.ctx || !this.master) return;
    this.master.disconnect();
    this.master = null;
  }

  /** Schedule a whole song from `fromStep`. Returns its length in seconds. */
  playSong(song: Song, fromStep = 0): number {
    const stepSec = 60 / song.bpm / STEPS_PER_BEAT;
    for (const n of song.notes) {
      if (n.start + n.length <= fromStep) continue;
      const start = Math.max(n.start, fromStep);
      this.note(n.pitch, 0.05 + (start - fromStep) * stepSec, (n.start + n.length - start) * stepSec);
    }
    return (totalSteps(song) - fromStep) * stepSec;
  }
}
