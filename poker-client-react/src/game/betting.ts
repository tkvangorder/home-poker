import type { PlayerAction } from '../api/types'
import { totalPot, type TableState } from './reducer'

/**
 * What the player on the clock may do. Bets and raises go on the wire as the total
 * the seat will have in this round (the "to" level), not the increment. A call sends
 * the chips it adds, capped to the stack so a short stack calls all in.
 */
export interface BetOptions {
  myTurn: boolean
  /** Chips this seat owes to stay in, capped to its stack. */
  toCall: number
  /** Calling would put the whole stack in. */
  callIsAllIn: boolean
  /** There is a bet this round (so the sizing button says Raise rather than Bet). */
  hasOpenBet: boolean
  /** Enough chips to bet or raise at all, if only all in. */
  canRaise: boolean
  /** Smallest legal bet/raise-to level (already capped to all in). */
  minTo: number
  /** All in, as a bet/raise-to level: the stack plus what is already in front of the seat. */
  maxTo: number
  /** Everything in the middle, bets on this street included. */
  pot: number
  bigBlind: number
  smallBlind: number
}

export function betOptions(table: TableState | null, position: number | null, stack: number): BetOptions {
  const committed = position != null ? (table?.seats[position]?.currentBetAmount ?? 0) : 0
  const callAmount = table?.callAmount ?? 0
  const currentBet = table?.currentBet ?? 0
  const bigBlind = table?.bigBlindAmount || 1
  const hasOpenBet = currentBet > 0
  const maxTo = stack + committed
  const minRaw = hasOpenBet ? currentBet + (table?.minimumRaise || bigBlind) : bigBlind
  const toCall = Math.min(callAmount, stack)
  return {
    myTurn: table != null && position != null && table.actionPosition === position,
    toCall,
    callIsAllIn: callAmount > 0 && callAmount >= stack,
    hasOpenBet,
    canRaise: hasOpenBet ? stack > callAmount : stack > 0,
    minTo: Math.min(minRaw, maxTo),
    maxTo,
    pot: table ? totalPot(table) : 0,
    bigBlind,
    smallBlind: table?.smallBlindAmount || 1,
  }
}

export function clampTo(options: BetOptions, amount: number): number {
  return Math.max(options.minTo, Math.min(Math.round(amount), options.maxTo))
}

/**
 * Raise-to level for a bet of `fraction` of the pot. Facing a bet that is the usual
 * pot-raise: call first, then raise by that share of the pot after the call.
 */
export function potSized(options: BetOptions, fraction: number, currentBet: number): number {
  const potAfterCall = options.pot + options.toCall
  return clampTo(options, currentBet + Math.floor(potAfterCall * fraction))
}

export function checkOrCall(options: BetOptions): PlayerAction {
  return options.toCall > 0 ? { type: 'call', amount: options.toCall } : { type: 'check' }
}

export function betOrRaise(options: BetOptions, to: number): PlayerAction {
  const amount = clampTo(options, to)
  return options.hasOpenBet ? { type: 'raise', amount } : { type: 'bet', amount }
}

/** What one click of a bet arrow is worth: a small blind or a big blind, as the player chose. */
export function betStep(options: BetOptions, unit: 'SB' | 'BB'): number {
  return Math.max(1, unit === 'SB' ? options.smallBlind : options.bigBlind)
}

/** The bet after one arrow click up (1) or down (-1), kept between the minimum and all in. */
export function stepBet(options: BetOptions, to: number, direction: 1 | -1, step: number): number {
  return clampTo(options, to + direction * step)
}
