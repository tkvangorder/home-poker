/** Every amount on the wire is in cents. */

/** 2500 -> "$25", 50 -> "$0.50", 125000 -> "$1,250". */
export function formatMoney(cents: number): string {
  const dollars = cents / 100
  const whole = Number.isInteger(dollars)
  return (
    (cents < 0 ? '-$' : '$') +
    Math.abs(dollars).toLocaleString('en-US', {
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    })
  )
}

/** Dollars typed by a person, as cents. 19.99 -> 1999 (not 1998.9999…). */
export function toCents(dollars: number): number {
  return Math.round(dollars * 100)
}

/** Cents as text for an amount box: "12.50", "25". */
export function toDollarText(cents: number): string {
  return Number.isInteger(cents / 100) ? String(cents / 100) : (cents / 100).toFixed(2)
}

/** Text typed into an amount box, as cents; null when it is not a number yet. */
export function parseDollars(text: string): number | null {
  const value = parseFloat(text.replace(/[^0-9.]/g, ''))
  return Number.isFinite(value) ? toCents(value) : null
}

/** How the table and the action bar show money: dollars only, big blinds only, or dollars with blinds alongside. */
export type AmountDisplay = 'DOLLARS' | 'BB' | 'BOTH'

function trimZeros(text: string): string {
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text
}

/** 1250 at a 50 big blind -> "25 BB"; 75 -> "1.5 BB". One decimal at most. */
export function formatBlinds(cents: number, bigBlind: number): string {
  return trimZeros((cents / (bigBlind || 1)).toFixed(1)) + ' BB'
}

/** An amount the way the player chose to see it: "$12.50", "25 BB" or "$12.50 (25 BB)". */
export function formatAmount(cents: number, bigBlind: number, display: AmountDisplay): string {
  if (display === 'BB') return formatBlinds(cents, bigBlind)
  if (display === 'BOTH') return `${formatMoney(cents)} (${formatBlinds(cents, bigBlind)})`
  return formatMoney(cents)
}

/**
 * Cents as text for a bet box. `unitCents` is what "1" in the box is worth: 100 for a
 * dollar box, the big blind for a box typed in big blinds.
 */
export function toAmountText(cents: number, unitCents: number): string {
  return unitCents === 100 ? toDollarText(cents) : trimZeros((cents / unitCents).toFixed(2))
}

/** Text typed into a bet box, as cents; null when it is not a number yet. See `toAmountText`. */
export function parseAmount(text: string, unitCents: number): number | null {
  const value = parseFloat(text.replace(/[^0-9.]/g, ''))
  return Number.isFinite(value) ? Math.round(value * unitCents) : null
}
