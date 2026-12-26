import type { HandPhase, PlayerAction } from '../api/types'
import { betOptions, checkOrCall } from './betting'
import type { TableState } from './reducer'

/** What a player can choose ahead of their turn: check while they owe nothing, fold or call once they do. */
export type PreActionChoice = 'check' | 'fold' | 'call'

/** A choice, with the betting it was made against. It lapses when that betting changes. */
export interface PreAction {
  choice: PreActionChoice
  tableId: string
  handNumber: number
  phase: HandPhase | null
  currentBet: number
}

const BETTING: Array<HandPhase | null> = ['PRE_FLOP_BETTING', 'FLOP_BETTING', 'TURN_BETTING', 'RIVER_BETTING']

/** What the seat owes to stay in, capped to its stack. (`table.callAmount` is for the seat on the clock.) */
export function owed(table: TableState, position: number): number {
  const seat = table.seats[position]
  return seat ? Math.min(Math.max(0, table.currentBet - seat.currentBetAmount), seat.chipCount) : 0
}

/**
 * Is this a live seat waiting on others in a betting round? That holds between one player acting
 * and the next being on the clock too, when nobody is. It includes a player who has already matched
 * the bet: someone may still raise.
 */
export function waitingToAct(table: TableState, position: number): boolean {
  const seat = table.seats[position]
  if (!seat || !BETTING.includes(table.phase) || table.actionPosition === position) return false
  return seat.status === 'ACTIVE' || seat.status === 'TO_ACT'
}

export function preAction(table: TableState, choice: PreActionChoice): PreAction {
  const { tableId, handNumber, phase, currentBet } = table
  return { choice, tableId, handNumber, phase, currentBet }
}

/**
 * The choice that still stands. Each lasts for one betting round. Check and call also end as soon
 * as someone bets or raises: a player who chose to check never folds or calls by it, and one who
 * chose to call never puts in more than they agreed to. A fold stands whatever the bet becomes.
 */
export function standingChoice(table: TableState, pre: PreAction | null): PreActionChoice | null {
  if (!pre || pre.tableId !== table.tableId || pre.handNumber !== table.handNumber || pre.phase !== table.phase) return null
  if (pre.choice !== 'fold' && pre.currentBet !== table.currentBet) return null
  return pre.choice
}

/** The action a choice makes on the player's turn. */
export function chosenAction(table: TableState, position: number, choice: PreActionChoice): PlayerAction {
  if (choice !== 'call') return { type: choice }
  return checkOrCall(betOptions(table, position, table.seats[position]?.chipCount ?? 0))
}
