/** Seconds left at or below which the clock turns urgent (red, pulsing). */
export const URGENT_SECONDS = 5;

export type TimerLevel = 'calm' | 'warning' | 'urgent';

/**
 * How pressing the action clock is. `frac` is the share of the clock remaining
 * (1 → full, 0 → expired); `secondsLeft` is the absolute time remaining.
 */
export function timerLevel(frac: number, secondsLeft: number): TimerLevel {
  if (secondsLeft <= URGENT_SECONDS || frac <= 0.2) return 'urgent';
  if (frac <= 0.5) return 'warning';
  return 'calm';
}

const LEVEL_COLORS: Record<TimerLevel, number> = {
  calm: 0xe9c46a,
  warning: 0xff9f1c,
  urgent: 0xff4d3d,
};

export function timerColor(level: TimerLevel): number {
  return LEVEL_COLORS[level];
}

/** Whole seconds to show on the clock: rounds up so it never reads 0 while time remains. */
export function secondsLabel(remainingMs: number): string {
  return String(Math.max(0, Math.ceil(remainingMs / 1000)));
}
