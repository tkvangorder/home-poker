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
