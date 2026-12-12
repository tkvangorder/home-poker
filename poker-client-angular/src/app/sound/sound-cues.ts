import { HandPlayerStatus } from '../game/game-events';

/** Every sound the table can make. `synth.ts` knows how each one is built. */
export type SoundCue =
  | 'check'
  | 'fold'
  | 'call'
  | 'bet'
  | 'raise'
  | 'all-in'
  | 'blind'
  | 'card'
  | 'your-turn'
  | 'nudge'
  | 'nudge-twice'
  | 'tick'
  | 'tick-last'
  | 'win'
  | 'win-own';

/** The sound for a player's action. Going all in outranks the kind of action that did it. */
export function cueForAction(actionType: string, resultingStatus: HandPlayerStatus | null): SoundCue | null {
  if (resultingStatus === 'ALL_IN' && actionType !== 'fold' && actionType !== 'check') return 'all-in';
  switch (actionType) {
    case 'fold':
    case 'check':
    case 'call':
    case 'bet':
    case 'raise':
      return actionType;
    default:
      return null;
  }
}

export interface TimedCue {
  /** Milliseconds from the start of the turn. */
  atMs: number;
  cue: SoundCue;
  /** 0..1, relative to the cue's normal loudness. */
  volume: number;
}

/** Seconds into a turn at which the player on the clock is reminded, once then twice. */
export const NUDGE_AT_SECONDS = [5, 15] as const;
/** The last seconds of the clock each get a tick. */
export const FINAL_TICK_SECONDS = 5;
/** Someone else's clock is audible, but quieter than your own. */
const OTHERS_TICK_VOLUME = 0.4;

/**
 * The warning sounds for one turn on the clock.
 * - Reminders at 5 s and 15 s into the turn, only for the local player's own turn
 *   (they are a nudge to act, and would be noise on every other player's turn).
 * - One tick per second for the final five seconds, for whoever is on the clock:
 *   full volume for your own clock, quieter for someone else's.
 *
 * `totalMs` is how long the player has from now. Reminders that would land
 * inside the final ticks are dropped.
 */
export function countdownCues(totalMs: number, ownTurn: boolean): TimedCue[] {
  const cues: TimedCue[] = [];
  const ticksStartMs = totalMs - FINAL_TICK_SECONDS * 1000;
  if (ownTurn) {
    NUDGE_AT_SECONDS.forEach((seconds, i) => {
      const atMs = seconds * 1000;
      if (atMs < ticksStartMs) cues.push({ atMs, cue: i === 0 ? 'nudge' : 'nudge-twice', volume: 1 });
    });
  }
  for (let secondsLeft = FINAL_TICK_SECONDS; secondsLeft >= 1; secondsLeft--) {
    const atMs = totalMs - secondsLeft * 1000;
    if (atMs < 0) continue;
    cues.push({
      atMs,
      cue: secondsLeft === 1 ? 'tick-last' : 'tick',
      volume: ownTurn ? 1 : OTHERS_TICK_VOLUME,
    });
  }
  return cues;
}
