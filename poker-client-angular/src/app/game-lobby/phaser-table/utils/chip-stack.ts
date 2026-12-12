export type ChipColor = 'ivory' | 'red' | 'blue' | 'black' | 'gold';

/** Chip values in big blinds, largest first, in the colours a card room would use. */
const DENOMINATIONS: Array<{ bigBlinds: number; color: ChipColor }> = [
  { bigBlinds: 500, color: 'gold' },
  { bigBlinds: 100, color: 'black' },
  { bigBlinds: 25, color: 'blue' },
  { bigBlinds: 5, color: 'red' },
  { bigBlinds: 1, color: 'ivory' },
];

export const MAX_STACK_CHIPS = 8;

/**
 * The chips to draw for an amount, bottom of the stack first (largest values at
 * the bottom). Purely decorative: the stack is capped at `maxChips`, keeping the
 * largest chips, and any positive amount shows at least one chip.
 */
export function chipStackFor(
  amountCents: number,
  bigBlindCents: number,
  maxChips: number = MAX_STACK_CHIPS,
): ChipColor[] {
  if (amountCents <= 0) return [];
  const bigBlind = bigBlindCents > 0 ? bigBlindCents : 1;
  let remaining = Math.floor(amountCents / bigBlind);
  const chips: ChipColor[] = [];
  for (const d of DENOMINATIONS) {
    while (remaining >= d.bigBlinds && chips.length < maxChips) {
      chips.push(d.color);
      remaining -= d.bigBlinds;
    }
  }
  if (chips.length === 0) chips.push('ivory');
  return chips;
}
