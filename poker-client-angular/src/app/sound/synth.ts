import { SoundCue } from './sound-cues';

/**
 * Every table sound, synthesised with the Web Audio API. There are no audio
 * files: each cue is a few oscillators and bursts of filtered noise scheduled on
 * the audio clock. Works against any BaseAudioContext, so the same code can be
 * rendered offline to check levels.
 */

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();

function noise(ctx: BaseAudioContext): AudioBufferSourceNode {
  let buffer = noiseBuffers.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buffer);
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  return src;
}

/** A gain node that jumps to `peak` at `t` and decays to silence over `decay` seconds. */
function pluck(ctx: BaseAudioContext, out: AudioNode, t: number, peak: number, decay: number, attack = 0.002): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(out);
  return g;
}

function tone(
  ctx: BaseAudioContext, out: AudioNode, t: number,
  freq: number, decay: number, peak: number, type: OscillatorType = 'sine', endFreq?: number,
): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + decay);
  osc.connect(pluck(ctx, out, t, peak, decay));
  osc.start(t);
  osc.stop(t + decay + 0.05);
}

function noiseBurst(
  ctx: BaseAudioContext, out: AudioNode, t: number, decay: number, peak: number,
  filterType: BiquadFilterType, freq: number, q = 1, endFreq?: number, attack = 0.002,
): void {
  const src = noise(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(freq, t);
  if (endFreq) filter.frequency.exponentialRampToValueAtTime(endFreq, t + attack + decay);
  filter.Q.value = q;
  src.connect(filter);
  filter.connect(pluck(ctx, out, t, peak, decay, attack));
  src.start(t, Math.random() * 0.5);
  src.stop(t + attack + decay + 0.05);
}

/** One clay chip landing on another: a bright click with a short ceramic ring. */
function chip(ctx: BaseAudioContext, out: AudioNode, t: number, peak: number): void {
  const pitch = 1900 + Math.random() * 900;
  noiseBurst(ctx, out, t, 0.035, peak * 0.7, 'bandpass', 3800 + Math.random() * 1400, 1.4);
  tone(ctx, out, t, pitch, 0.04, peak * 0.45);
  tone(ctx, out, t, pitch * 1.52, 0.025, peak * 0.2);
}

/** A run of chips: `count` clicks at slightly uneven intervals. Returns when it ends. */
function chips(ctx: BaseAudioContext, out: AudioNode, t: number, count: number, peak: number): number {
  let at = t;
  for (let i = 0; i < count; i++) {
    chip(ctx, out, at, peak * (0.7 + Math.random() * 0.3));
    at += 0.03 + Math.random() * 0.045;
  }
  return at;
}

/** Knuckles on the felt. */
function knock(ctx: BaseAudioContext, out: AudioNode, t: number, peak: number): void {
  tone(ctx, out, t, 190, 0.11, peak, 'sine', 70);
  noiseBurst(ctx, out, t, 0.03, peak * 0.35, 'lowpass', 900);
}

/** A struck bell: the note plus two quieter overtones. */
function bell(ctx: BaseAudioContext, out: AudioNode, t: number, freq: number, decay: number, peak: number): void {
  tone(ctx, out, t, freq, decay, peak, 'sine');
  tone(ctx, out, t, freq * 2, decay * 0.6, peak * 0.3, 'sine');
  tone(ctx, out, t, freq * 3.01, decay * 0.35, peak * 0.12, 'sine');
}

const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const A5 = 880;
const C6 = 1046.5;

/**
 * Schedule `cue` to start at time `t` (in the context's clock), into `out`.
 * Returns the cue's length in seconds.
 */
export function renderCue(ctx: BaseAudioContext, out: AudioNode, cue: SoundCue, t: number): number {
  switch (cue) {
    case 'check':
      // Two taps on the table.
      knock(ctx, out, t, 0.7);
      knock(ctx, out, t + 0.13, 0.55);
      return 0.3;
    case 'fold':
      // Cards sliding into the muck.
      noiseBurst(ctx, out, t, 0.22, 0.7, 'bandpass', 2200, 0.8, 500, 0.03);
      return 0.26;
    case 'blind':
      return chips(ctx, out, t, 2, 0.45) - t + 0.05;
    case 'call':
      return chips(ctx, out, t, 3, 0.6) - t + 0.05;
    case 'bet':
      return chips(ctx, out, t, 5, 0.7) - t + 0.05;
    case 'raise':
      return chips(ctx, out, t, 7, 0.8) - t + 0.05;
    case 'all-in': {
      // The whole stack pushed forward: a thud, then a long spill of chips.
      tone(ctx, out, t, 110, 0.3, 0.8, 'sine', 45);
      const end = chips(ctx, out, t + 0.03, 14, 0.85);
      return end - t + 0.05;
    }
    case 'card':
      // One card flicked across the felt.
      noiseBurst(ctx, out, t, 0.07, 0.36, 'highpass', 2600, 0.7, 5200, 0.008);
      return 0.09;
    case 'your-turn':
      bell(ctx, out, t, E5, 0.35, 0.3);
      bell(ctx, out, t + 0.12, A5, 0.5, 0.3);
      return 0.65;
    case 'nudge':
      tone(ctx, out, t, 880, 0.09, 0.35, 'triangle');
      return 0.12;
    case 'nudge-twice':
      tone(ctx, out, t, 880, 0.09, 0.4, 'triangle');
      tone(ctx, out, t + 0.15, 880, 0.09, 0.4, 'triangle');
      return 0.28;
    case 'tick':
      tone(ctx, out, t, 1000, 0.06, 0.45, 'triangle');
      noiseBurst(ctx, out, t, 0.015, 0.15, 'highpass', 3000);
      return 0.08;
    case 'tick-last':
      // The final second: higher, and doubled.
      tone(ctx, out, t, 1320, 0.07, 0.5, 'triangle');
      tone(ctx, out, t + 0.14, 1320, 0.12, 0.5, 'triangle');
      return 0.3;
    case 'win':
      // Someone takes the pot: a short chime and the chips being pulled in.
      bell(ctx, out, t, G5, 0.5, 0.3);
      bell(ctx, out, t + 0.11, C6, 0.8, 0.3);
      chips(ctx, out, t + 0.12, 9, 0.5);
      return 1.0;
    case 'win-own': {
      // You take the pot: a rising arpeggio that lands on a chord, over a long rake of chips.
      [C5, E5, G5, C6].forEach((f, i) => bell(ctx, out, t + i * 0.09, f, 0.7, 0.3));
      [C5, E5, G5, C6].forEach((f) => bell(ctx, out, t + 0.42, f, 1.3, 0.2));
      chips(ctx, out, t + 0.15, 16, 0.55);
      return 1.8;
    }
  }
}
