/**
 * Emotes and throwables: what the table can play, and the geometry of the menu they are
 * picked from. The server only relays a name (`Emote` / `ThrowableItem`); everything about
 * how one looks and moves is decided here.
 *
 * To add one: add the enum constant on the server, then one entry below. The menu makes
 * room by itself (see `ringRadius`), and a client that has no entry for a name ignores it.
 */

/** How an emote's icon moves while it sits over the player's avatar. */
export type EmoteMotion = 'spin' | 'hop' | 'shake' | 'drift' | 'beat' | 'drip' | 'look' | 'rain';

export interface EmoteDef {
  /** The server's `Emote` name. */
  id: string;
  /** Short name under the menu button. */
  label: string;
  /** The word that rises off the seat when it plays. */
  word: string;
  /** One SVG path, drawn as a stroke in a 24 x 24 box. */
  icon: string;
  motion: EmoteMotion;
}

/** How a throwable crosses the table: a high tumbling arc, a low fast spin, or a slide. */
export type Flight = 'lob' | 'flick' | 'slide';
/** What happens when it arrives: it bursts and drips, it bursts, or it stays a moment. */
export type Impact = 'splat' | 'burst' | 'land';

export interface ThrowableDef {
  /** The server's `ThrowableItem` name. */
  id: string;
  label: string;
  /** The word that rises off the target's seat on impact. */
  word: string;
  icon: string;
  /** Colour of the item in flight and of its impact. */
  color: number;
  flight: Flight;
  impact: Impact;
}

const FACE = 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z';

export const EMOTES: readonly EmoteDef[] = [
  { id: 'NICE_HAND', label: 'Nice hand', word: 'Nice hand', motion: 'spin',
    icon: 'M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9 6.6 19.8l1.1-6.1L3.2 9.4l6.1-.8z' },
  { id: 'LAUGH', label: 'Ha!', word: 'Ha ha!', motion: 'hop',
    icon: `${FACE} M7.5 10q1.2-1.6 2.4 0 M14.1 10q1.2-1.6 2.4 0 M7.5 13.5h9a4.5 4.5 0 0 1-9 0z` },
  { id: 'TILT', label: 'Tilt', word: 'Tilted', motion: 'shake',
    icon: `${FACE} M7 8.5l3 1.5 M17 8.5l-3 1.5 M8.5 16q3.5-3 7 0` },
  { id: 'SLEEPY', label: 'Zzz', word: 'Zzz', motion: 'drift',
    icon: 'M5 6h6l-6 7h6 M14 11h5l-5 6h5' },
  { id: 'OUCH', label: 'Ouch', word: 'Ouch', motion: 'beat',
    icon: 'M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.5 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z M12 7.5l-1.5 3 3 2-1.5 3' },
  { id: 'SWEATING', label: 'Sweating', word: 'Gulp', motion: 'drip',
    icon: 'M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5z' },
  { id: 'I_SEE_YOU', label: 'I see you', word: 'I see you', motion: 'look',
    icon: 'M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5z' },
  { id: 'SHIP_IT', label: 'Ship it', word: 'Ship it!', motion: 'rain',
    icon: 'M4 8c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z M4 8v4c0 1.7 3.6 3 8 3s8-1.3 8-3V8 M4 12v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4' },
];

export const THROWABLES: readonly ThrowableDef[] = [
  { id: 'TOMATO', label: 'Tomato', word: 'Splat!', color: 0xe5483a, flight: 'lob', impact: 'splat',
    icon: 'M12 7a7 7 0 1 0 0 14a7 7 0 0 0 0-14z M12 7c-1-2-3-2.5-4-2 M12 7c1-2 3-2.5 4-2 M12 7V4' },
  { id: 'FISH', label: 'Fish', word: 'Fish!', color: 0x7fc4d8, flight: 'lob', impact: 'burst',
    icon: 'M3 12c3-5 9-6 13-2l5-3v10l-5-3c-4 4-10 3-13-2z M7.5 11v.5' },
  { id: 'HORSESHOE', label: 'Horseshoe', word: 'Lucky!', color: 0xe9c46a, flight: 'flick', impact: 'land',
    icon: 'M6 4v9a6 6 0 0 0 12 0V4h-3v9a3 3 0 0 1-6 0V4z' },
  { id: 'TISSUES', label: 'Tissues', word: 'There, there', color: 0xf6efe0, flight: 'lob', impact: 'land',
    icon: 'M4 12h16v8H4z M8 12c0-3 1-5 2.5-7 1 2 2 2 3 0C15 7 16 9 16 12' },
  { id: 'CHIP', label: 'Chip', word: 'Tip!', color: 0xff9f1c, flight: 'flick', impact: 'land',
    icon: `${FACE} M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8z M12 3v2.5 M12 18.5V21 M3 12h2.5 M18.5 12H21` },
  { id: 'BEER', label: 'Beer', word: 'Cheers!', color: 0xf2b63c, flight: 'slide', impact: 'burst',
    icon: 'M6 6h10v13H6z M16 9h2.5a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H16 M9 10v5 M13 10v5' },
  { id: 'SNOWBALL', label: 'Snowball', word: 'Cooler', color: 0xdff1fb, flight: 'lob', impact: 'splat',
    icon: 'M12 3v18 M4.2 7.5l15.6 9 M19.8 7.5l-15.6 9' },
  { id: 'ROSE', label: 'Rose', word: 'Respect', color: 0xe36a8a, flight: 'lob', impact: 'land',
    icon: 'M12 21v-9 M12 12c-3 0-5-2-5-4.5S9 3 12 5c3-2 5 0 5 2.5S15 12 12 12z M12 17c-2 0-3.5-1-4-2.5 M12 15c2 0 3.5-.5 4-2' },
];

/** The emote the server calls `id`, or undefined when this client does not know it. */
export function findEmote(id: string): EmoteDef | undefined {
  return EMOTES.find((e) => e.id === id);
}

/** The throwable the server calls `id`, or undefined when this client does not know it. */
export function findThrowable(id: string): ThrowableDef | undefined {
  return THROWABLES.find((t) => t.id === id);
}

/** Texture key of an emote's or throwable's icon. */
export function anticIconKey(id: string): string {
  return `antic-${id}`;
}

/** Gap between neighbouring buttons on a ring, as a share of the button size. */
const BUTTON_GAP = 0.08;

/**
 * The smallest radius at which `count` round buttons, spread evenly over an arc of
 * `spanDeg`, do not touch. Never less than `minRadius`. This is what lets the lists grow:
 * more entries push the ring outward instead of overlapping.
 */
export function ringRadius(count: number, buttonSize: number, spanDeg: number, minRadius: number): number {
  if (count < 2) return minRadius;
  const stepRad = ((spanDeg / (count - 1)) * Math.PI) / 180;
  const needed = (buttonSize * (1 + BUTTON_GAP)) / (2 * Math.sin(stepRad / 2));
  return Math.max(minRadius, needed);
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Where `count` buttons sit on a ring of `radius`: offsets from the ring's centre, spread
 * evenly over `spanDeg` and centred on the direction `facingRad` (screen coordinates, y
 * down). A single button sits straight ahead.
 */
export function fanSlots(count: number, radius: number, facingRad: number, spanDeg: number): Point[] {
  const span = (spanDeg * Math.PI) / 180;
  return Array.from({ length: count }, (_, i) => {
    const angle = count === 1 ? facingRad : facingRad - span / 2 + (span * i) / (count - 1);
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
  });
}

/**
 * Where a thrown item is at progress `t` (0 to 1) of its flight: a straight line from
 * `from` to `to`, lifted by an arc that peaks `arcHeight` above the line half-way.
 */
export function flightPoint(from: Point, to: Point, t: number, arcHeight: number): Point {
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t - arcHeight * 4 * t * (1 - t),
  };
}

/** Whole seconds until a throwable is ready again; 0 when it is ready or was never thrown. */
export function cooldownSecondsLeft(readyAtMs: number | undefined, nowMs: number): number {
  if (readyAtMs == null || readyAtMs <= nowMs) return 0;
  return Math.ceil((readyAtMs - nowMs) / 1000);
}
