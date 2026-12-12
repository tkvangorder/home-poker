/** One player's line in the stacks report. All amounts in cents. */
export interface StackLine {
  userId: string;
  displayName: string;
  /** Chips the player holds now (or left the game with). */
  chipCount: number;
  /** Everything they bought in for. */
  buyInTotal: number;
  /** Winnings so far: chips minus buy-ins. Negative when they are down. */
  net: number;
}

/** What the report needs to know about a player. All amounts in cents. */
export interface StackPlayer {
  userId: string;
  displayName: string;
  chipCount: number;
  buyInTotal: number;
}

/**
 * Every player in the game, including those who have left, from the biggest
 * winner to the biggest loser. Ties keep the larger stack first, then go by name.
 */
export function stacksReport(players: ReadonlyArray<StackPlayer>): StackLine[] {
  return players
    .map((p) => ({
      userId: p.userId,
      displayName: p.displayName,
      chipCount: p.chipCount,
      buyInTotal: p.buyInTotal,
      net: p.chipCount - p.buyInTotal,
    }))
    .sort((a, b) => b.net - a.net || b.chipCount - a.chipCount || a.displayName.localeCompare(b.displayName));
}

/** 1250 -> "+$12.50", -500 -> "-$5.00", 0 -> "$0.00". */
export function formatNet(cents: number): string {
  const dollars = '$' + (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cents > 0 ? `+${dollars}` : cents < 0 ? `-${dollars}` : dollars;
}

/** 1250 -> "$12.50" */
export function formatMoney(cents: number): string {
  return '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
