import type { PotResult } from '../api/types'

/** What one winner collects from a hand, across every pot they won or shared. */
export interface Payout {
  userId: string
  seatPosition: number
  amount: number
}

/** One payout per winner, the largest first. */
export function payouts(potResults: PotResult[]): Payout[] {
  const byUser = new Map<string, Payout>()
  for (const pot of potResults) {
    for (const w of pot.winners) {
      const sofar = byUser.get(w.userId)
      if (sofar) sofar.amount += w.amount
      else byUser.set(w.userId, { userId: w.userId, seatPosition: w.seatPosition, amount: w.amount })
    }
  }
  return [...byUser.values()].sort((a, b) => b.amount - a.amount)
}

/** How many chips cross the table for each payout: more for a bigger share, never fewer than `least`. */
export function chipCounts(list: Payout[], chips = 12, least = 4): number[] {
  const total = list.reduce((sum, p) => sum + p.amount, 0)
  return list.map((p) => Math.max(least, Math.round(total > 0 ? (chips * p.amount) / total : 0)))
}
