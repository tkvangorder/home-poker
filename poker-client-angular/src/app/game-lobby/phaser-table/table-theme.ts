/**
 * Shared look of the poker table: the card-room palette, the two type roles and
 * the motion preference. Game objects keep their own layout constants; anything
 * that has to match across objects (brass, felt, chip colours, fonts) lives here.
 */
export const PALETTE = {
  brass: 0xe9c46a,
  brassBright: 0xffe29a,
  brassDeep: 0xa67c1f,
  ink: 0x120b07,
  plate: 0x17100c,
  ivory: 0xf6efe0,
  urgent: 0xff4d3d,
  amber: 0xff9f1c,
  lamp: 0xffdc9c,
} as const;

export const PALETTE_CSS = {
  brass: '#e9c46a',
  brassBright: '#ffe29a',
  ink: '#120b07',
  ivory: '#f6efe0',
  urgent: '#ff4d3d',
  muted: 'rgba(246,239,224,0.6)',
} as const;

/** Placard face: winner banner, pot, action callouts. Loaded by BootScene. */
export const DISPLAY_FONT = '"Alfa Slab One", Rockwell, Georgia, serif';
/** Everything small: names, stacks, labels. */
export const UI_FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

export function formatChips(cents: number): string {
  return '$' + (cents / 100).toFixed(2);
}

/** True when the user asked the OS for less motion: no shake, confetti or spinning rays. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
