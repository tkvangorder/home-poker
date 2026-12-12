import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { SoundCue } from './sound-cues';
import { renderCue } from './synth';

export const SOUND_MUTED_STORAGE_KEY = 'pokerSound.muted';
const MASTER_VOLUME = 0.6;

/**
 * Plays table sounds and remembers whether the user muted them.
 *
 * Browsers only let a page make sound after the user has interacted with it. A
 * cue asked for before that is dropped rather than queued: sound that arrives
 * late is worse than none.
 */
@Injectable({
  providedIn: 'root',
})
export class SoundService {
  private readonly muted$ = new BehaviorSubject<boolean>(this.readMuted());
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private unlockInstalled = false;

  get muted(): boolean {
    return this.muted$.value;
  }

  getMuted(): Observable<boolean> {
    return this.muted$.asObservable();
  }

  setMuted(muted: boolean): void {
    this.muted$.next(muted);
    try {
      localStorage.setItem(SOUND_MUTED_STORAGE_KEY, String(muted));
    } catch {
      // ignore persistence failures (e.g. private mode)
    }
  }

  toggleMuted(): void {
    this.setMuted(!this.muted);
  }

  /** Play a cue now. `volume` (0..1) scales it relative to its normal loudness. */
  play(cue: SoundCue, volume = 1): void {
    if (this.muted) return;
    const ctx = this.context();
    if (!ctx || !this.master) return;
    if (ctx.state !== 'running') {
      void ctx.resume().catch(() => undefined);
      return;
    }
    let out: AudioNode = this.master;
    if (volume < 1) {
      const trim = ctx.createGain();
      trim.gain.value = Math.max(0, volume);
      trim.connect(this.master);
      out = trim;
    }
    renderCue(ctx, out, cue, ctx.currentTime + 0.01);
  }

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = typeof window !== 'undefined'
      ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
    } catch {
      return null;
    }
    // A limiter after the master volume, so a pile-up of cues can't clip.
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 12;
    limiter.connect(this.ctx.destination);
    this.master = this.ctx.createGain();
    this.master.gain.value = MASTER_VOLUME;
    this.master.connect(limiter);
    this.installUnlock();
    return this.ctx;
  }

  /** Resume the audio context on the first click or key press, if the browser started it suspended. */
  private installUnlock(): void {
    if (this.unlockInstalled || typeof document === 'undefined') return;
    this.unlockInstalled = true;
    const unlock = (): void => {
      void this.ctx?.resume().catch(() => undefined);
      document.removeEventListener('pointerdown', unlock);
      document.removeEventListener('keydown', unlock);
    };
    document.addEventListener('pointerdown', unlock);
    document.addEventListener('keydown', unlock);
  }

  private readMuted(): boolean {
    try {
      return localStorage.getItem(SOUND_MUTED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }
}
