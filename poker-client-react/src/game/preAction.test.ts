import { describe, expect, it } from 'vitest'
import type { HandPlayerStatus } from '../api/types'
import { chosenAction, waitingToAct, owed, preAction, standingChoice } from './preAction'
import { initialTable, type TableState } from './reducer'

const seat = (seatPosition: number, chipCount: number, currentBetAmount: number, status: HandPlayerStatus = 'ACTIVE') => ({
  seatPosition,
  userId: 'u' + seatPosition,
  status,
  chipCount,
  currentBetAmount,
})

/** We are seat 2, waiting on seat 1. */
function table(extra: Partial<TableState> = {}): TableState {
  return {
    ...initialTable('t', { smallBlind: 25, bigBlind: 50 }),
    handNumber: 3,
    phase: 'FLOP_BETTING',
    actionPosition: 1,
    seats: { 1: seat(1, 1000, 0), 2: seat(2, 1000, 0) },
    ...extra,
  }
}
/** Seat 1 bets, and the action comes to us. */
const facing = (bet: number, extra: Partial<TableState> = {}) =>
  table({
    actionPosition: 2,
    currentBet: bet,
    callAmount: bet,
    seats: { 1: seat(1, 1000 - bet, bet), 2: seat(2, 1000, 0) },
    ...extra,
  })

describe('waiting to act', () => {
  it('is a live player waiting on someone else, also while nobody is on the clock', () => {
    expect(waitingToAct(table(), 2)).toBe(true)
    expect(waitingToAct(table({ actionPosition: null }), 2)).toBe(true)
    expect(waitingToAct(table({ actionPosition: 2 }), 2)).toBe(false)
  })

  it('is not a player who is folded, all in, waiting or absent, nor anyone outside a betting round', () => {
    for (const status of ['FOLDED', 'ALL_IN', 'WAITING', 'SITTING_OUT'] as const) {
      expect(waitingToAct(table({ seats: { 2: seat(2, 1000, 0, status) } }), 2)).toBe(false)
    }
    expect(waitingToAct(table(), 5)).toBe(false)
    expect(waitingToAct(table({ phase: 'FLOP' }), 2)).toBe(false)
    expect(waitingToAct(table({ phase: 'SHOWDOWN' }), 2)).toBe(false)
  })

  it('includes a player who has already matched the bet', () => {
    const called = table({
      currentBet: 100,
      actions: { 2: { type: 'call', amount: 100 } },
      seats: { 1: seat(1, 1000, 0), 2: seat(2, 900, 100) },
    })
    expect(waitingToAct(called, 2)).toBe(true)
    expect(owed(called, 2)).toBe(0)
  })
})

describe('choosing ahead', () => {
  it('owes the difference to the current bet, capped to the stack', () => {
    const seats = { 2: seat(2, 60, 25) }
    expect(owed(table({ currentBet: 50, seats }), 2)).toBe(25)
    expect(owed(table({ currentBet: 500, seats }), 2)).toBe(60)
    expect(owed(table({ currentBet: 25, seats }), 2)).toBe(0)
  })

  it('checks when nobody has bet', () => {
    const turn = table({ actionPosition: 2 })
    expect(standingChoice(turn, preAction(table(), 'check'))).toBe('check')
    expect(chosenAction(turn, 2, 'check')).toEqual({ type: 'check' })
  })

  it('drops a check when someone bets, rather than folding', () => {
    expect(standingChoice(facing(100), preAction(table(), 'check'))).toBeNull()
  })

  it('drops a call when someone raises', () => {
    const call = preAction(facing(100, { actionPosition: 3 }), 'call')
    expect(standingChoice(facing(300), call)).toBeNull()
  })

  it('keeps a call while the bet stands', () => {
    const call = preAction(facing(100, { actionPosition: 3 }), 'call')
    expect(standingChoice(facing(100), call)).toBe('call')
    expect(chosenAction(facing(100), 2, 'call')).toEqual({ type: 'call', amount: 100 })
  })

  it('keeps a fold through raises', () => {
    const fold = preAction(facing(100, { actionPosition: 3 }), 'fold')
    expect(standingChoice(facing(300), fold)).toBe('fold')
    expect(chosenAction(facing(300), 2, 'fold')).toEqual({ type: 'fold' })
  })

  it('lasts for one betting round', () => {
    const fold = preAction(table(), 'fold')
    expect(standingChoice(table({ phase: 'TURN_BETTING' }), fold)).toBeNull()
    expect(standingChoice(table({ handNumber: 4 }), fold)).toBeNull()
  })
})
