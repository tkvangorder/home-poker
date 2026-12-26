import { describe, expect, it } from 'vitest'
import { Choreographer, type CardSlot } from '../table/choreography'
import { betOptions, betOrRaise, betStep, checkOrCall, potSized, stepBet, type BetOptions } from './betting'
import { buyInPrompt, shouldGiveUpSeat } from './buyIn'
import { cardIndex, cardParts, FACE_DOWN, handName, isKnown } from './cards'
import { formatAmount, formatBlinds, formatMoney, parseAmount, parseDollars, toAmountText } from './money'
import { addHints, HINT_LIFE, liveHints } from './chatHints'
import type { LogEntry } from './reducer'
import { chipCounts, payouts } from './payouts'
import { DEFAULT_SETTINGS, normalizeSettings } from './settings'
import { initialTable, type TableState } from './reducer'

function table(extra: Partial<TableState>): TableState {
  return { ...initialTable('t', { smallBlind: 25, bigBlind: 50 }), ...extra }
}
const seat = (seatPosition: number, chipCount: number, currentBetAmount: number) => ({
  seatPosition,
  userId: 'u' + seatPosition,
  status: 'ACTIVE' as const,
  chipCount,
  currentBetAmount,
})

describe('betting', () => {
  it('raises to at least the current bet plus the minimum raise', () => {
    const t = table({
      actionPosition: 1,
      currentBet: 50,
      minimumRaise: 50,
      callAmount: 25,
      seats: { 1: seat(1, 975, 25), 2: seat(2, 950, 50) },
    })
    const options = betOptions(t, 1, 975)
    expect(options.myTurn).toBe(true)
    expect(options.toCall).toBe(25)
    expect(options.minTo).toBe(100)
    expect(options.maxTo).toBe(1000)
    expect(checkOrCall(options)).toEqual({ type: 'call', amount: 25 })
    expect(betOrRaise(options, 60)).toEqual({ type: 'raise', amount: 100 })
    expect(betOrRaise(options, 5000)).toEqual({ type: 'raise', amount: 1000 })
  })

  it('opens with a bet of at least the big blind and checks when nothing is owed', () => {
    const t = table({ actionPosition: 1, currentBet: 0, callAmount: 0, seats: { 1: seat(1, 1000, 0) } })
    const options = betOptions(t, 1, 1000)
    expect(checkOrCall(options)).toEqual({ type: 'check' })
    expect(betOrRaise(options, 10)).toEqual({ type: 'bet', amount: 50 })
  })

  it('calls all in when the stack is short, and cannot raise', () => {
    const t = table({ actionPosition: 1, currentBet: 500, minimumRaise: 500, callAmount: 500, seats: { 1: seat(1, 200, 0) } })
    const options = betOptions(t, 1, 200)
    expect(options.callIsAllIn).toBe(true)
    expect(options.canRaise).toBe(false)
    expect(checkOrCall(options)).toEqual({ type: 'call', amount: 200 })
  })

  it('sizes a pot raise as call plus the pot after calling', () => {
    // Pot 100 from earlier streets, villain bet 100, we have nothing in.
    const t = table({
      actionPosition: 1,
      currentBet: 100,
      minimumRaise: 100,
      callAmount: 100,
      pots: [{ amount: 100, seatPositions: [1, 2] }],
      seats: { 1: seat(1, 5000, 0), 2: seat(2, 5000, 100) },
    })
    const options = betOptions(t, 1, 5000)
    // Pot 200 with the bet; after our call 300; raise to 100 + 300.
    expect(potSized(options, 1, t.currentBet)).toBe(400)
  })
})

describe('buy-in prompt', () => {
  it('asks a player with no chips and no seat to take one', () => {
    expect(
      buyInPrompt({ gameStatus: 'SEATING', player: { chipCount: 0, tableId: null }, tablePhase: null, seatStatus: null })
    ).toBe('take-seat')
  })
  it('leaves an all-in player alone mid-hand', () => {
    expect(
      buyInPrompt({
        gameStatus: 'ACTIVE',
        player: { chipCount: 0, tableId: 't' },
        tablePhase: 'FLOP_BETTING',
        seatStatus: 'ALL_IN',
      })
    ).toBe('none')
  })
  it('offers a rebuy between hands', () => {
    expect(
      buyInPrompt({ gameStatus: 'ACTIVE', player: { chipCount: 0, tableId: 't' }, tablePhase: 'PREDEAL', seatStatus: 'ACTIVE' })
    ).toBe('rebuy')
  })
  it('gives up the seat once per rebuy wait', () => {
    expect(shouldGiveUpSeat(true, 'd1', null)).toBe(true)
    expect(shouldGiveUpSeat(true, 'd1', 'd1')).toBe(false)
    expect(shouldGiveUpSeat(false, 'd1', null)).toBe(false)
  })
})

describe('cards and money', () => {
  it('numbers cards the way the card painter does', () => {
    expect(cardIndex({ value: 'TWO', suit: 'CLUB' })).toBe(0)
    expect(cardIndex({ value: 'ACE', suit: 'SPADE' })).toBe(51)
    expect(cardParts(cardIndex({ value: 'TEN', suit: 'HEART' }))).toMatchObject({ rank: '10', suit: '♥', red: true })
  })
  it('names hands the way players say them', () => {
    expect(handName('PAIR : [SIX, SIX, QUEEN, JACK, TEN]')).toBe('Pair of Sixes')
    expect(handName('HIGH_CARD : [KING, QUEEN, TEN, EIGHT, SEVEN]')).toBe('King high')
    expect(handName('TWO_PAIR : [ACE, ACE, SEVEN, SEVEN, NINE]')).toBe('Two pair, Aces and Sevens')
    expect(handName('FULL_HOUSE : [SIX, SIX, SIX, KING, KING]')).toBe('Full house, Sixes over Kings')
    expect(handName('STRAIGHT : [ACE, FIVE, FOUR, THREE, TWO]')).toBe('Straight, Five high')
    expect(handName('STRAIGHT_FLUSH : [ACE, KING, QUEEN, JACK, TEN]')).toBe('Royal flush')
    expect(handName('Last player standing')).toBe('Last player standing')
  })
  it('formats and parses cents', () => {
    expect(formatMoney(2500)).toBe('$25')
    expect(formatMoney(50)).toBe('$0.50')
    expect(formatMoney(125000)).toBe('$1,250')
    expect(parseDollars('19.99')).toBe(1999)
    expect(parseDollars('')).toBeNull()
  })
})

describe('amount display', () => {
  it('shows an amount in dollars, big blinds or both', () => {
    expect(formatBlinds(1250, 50)).toBe('25 BB')
    expect(formatBlinds(75, 50)).toBe('1.5 BB')
    expect(formatAmount(1250, 50, 'DOLLARS')).toBe('$12.50')
    expect(formatAmount(1250, 50, 'BB')).toBe('25 BB')
    expect(formatAmount(1250, 50, 'BOTH')).toBe('$12.50 (25 BB)')
  })
  it('reads and writes the bet box in dollars or in big blinds', () => {
    expect(toAmountText(1250, 100)).toBe('12.50')
    expect(toAmountText(1250, 200)).toBe('6.25')
    expect(toAmountText(600, 200)).toBe('3')
    expect(parseAmount('2.5', 200)).toBe(500)
    expect(parseAmount('19.99', 100)).toBe(1999)
    expect(parseAmount('', 200)).toBeNull()
  })
})

describe('bet arrows', () => {
  const options = { minTo: 400, maxTo: 5000, smallBlind: 100, bigBlind: 200 } as BetOptions
  it('step by a small or a big blind', () => {
    expect(betStep(options, 'SB')).toBe(100)
    expect(betStep(options, 'BB')).toBe(200)
  })
  it('stay between the minimum bet and all in', () => {
    expect(stepBet(options, 400, 1, 200)).toBe(600)
    expect(stepBet(options, 600, -1, 200)).toBe(400)
    expect(stepBet(options, 400, -1, 200)).toBe(400)
    expect(stepBet(options, 4900, 1, 200)).toBe(5000)
  })
})

describe('table settings', () => {
  it('fall back to the defaults for anything unknown', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings({ stepUnit: 'CUSTOM', display: 'EUROS' })).toEqual(DEFAULT_SETTINGS)
    expect(normalizeSettings({ stepUnit: 'SB', display: 'BOTH' })).toEqual({ stepUnit: 'SB', display: 'BOTH' })
  })
})

describe('chat hints', () => {
  const chat = (id: number, text = 'hi'): LogEntry => ({ id, kind: 'chat', text, time: '', senderId: 'fred' })
  it('show chat for a few seconds', () => {
    const hints = addHints([], [chat(1)], 1000)
    expect(hints).toEqual([{ id: 1, senderId: 'fred', text: 'hi', expires: 1000 + HINT_LIFE }])
    expect(liveHints(hints, 1000 + HINT_LIFE - 1)).toBe(hints)
    expect(liveHints(hints, 1000 + HINT_LIFE)).toEqual([])
  })
  it('keep only the newest three, dropping the oldest first', () => {
    const first = addHints([], [chat(1), chat(2), chat(3)], 0)
    expect(addHints(first, [chat(4)], 10).map((h) => h.id)).toEqual([2, 3, 4])
  })
  it('leave out everything that is not chat', () => {
    expect(addHints([], [{ id: 1, kind: 'action', text: 'Fred folds', time: '' }], 0)).toEqual([])
  })
})

describe('choreography', () => {
  const dealOrder = (s: number) => (s - 1 + 9) % 9
  const pan = () => 0
  const hole = (seatNo: number, value: number | null): CardSlot[] => [0, 1].map((index) => ({ key: `s${seatNo}-${index}`, value, seat: seatNo, index }))

  it('deals hole cards around the table twice, then the board in order', () => {
    const c = new Choreographer()
    c.update({ slots: [], dealOrder, pan })
    const dealt = c.update({ slots: [...hole(2, null), ...hole(1, 5)], dealOrder, pan })
    expect(dealt.kind).toBe('deal')
    expect(dealt.motions['s1-0'].order).toBe(0)
    expect(dealt.motions['s2-0'].order).toBe(1)
    expect(dealt.motions['s1-1'].order).toBe(2)
    const flop = c.update({
      slots: [...hole(2, null), ...hole(1, 5), ...[0, 1, 2].map((i) => ({ key: 'b' + i, value: 10 + i, seat: null, index: i }))],
      dealOrder,
      pan,
    })
    expect(flop.kind).toBe('board')
    expect(Object.keys(flop.motions)).toEqual(['b0', 'b1', 'b2'])
    expect(flop.epoch).toBe(dealt.epoch + 1)
  })

  it('turns a shown hand over together and answers the same slots the same way', () => {
    const c = new Choreographer()
    c.update({ slots: hole(2, null), dealOrder, pan })
    const slots = [{ key: 's2-0', value: 7, seat: 2, index: 0 }, { key: 's2-1', value: 8, seat: 2, index: 1 }]
    const shown = c.update({ slots, dealOrder, pan })
    expect(shown.kind).toBe('reveal')
    expect(shown.motions['s2-0']).toEqual({ motion: 'flip', order: 0 })
    expect(shown.motions['s2-1']).toEqual({ motion: 'flip', order: 0 })
    expect(c.update({ slots, dealOrder, pan })).toBe(shown)
  })
})

describe('payouts', () => {
  const winner = (seatPosition: number, amount: number) => ({
    seatPosition,
    userId: 'u' + seatPosition,
    amount,
    handDescription: '',
    winningCards: [],
  })

  it('adds up what a winner collects across pots, largest first', () => {
    const list = payouts([
      { potIndex: 0, potAmount: 300, winners: [winner(2, 150), winner(4, 150)] },
      { potIndex: 1, potAmount: 200, winners: [winner(4, 200)] },
    ])
    expect(list).toEqual([
      { userId: 'u4', seatPosition: 4, amount: 350 },
      { userId: 'u2', seatPosition: 2, amount: 150 },
    ])
  })

  it('has nothing to pay when there are no results', () => {
    expect(payouts([])).toEqual([])
  })

  it('sends chips in proportion, with a few for even the smallest share', () => {
    expect(chipCounts([{ userId: 'a', seatPosition: 1, amount: 500 }])).toEqual([12])
    expect(
      chipCounts([
        { userId: 'a', seatPosition: 1, amount: 900 },
        { userId: 'b', seatPosition: 2, amount: 100 },
      ])
    ).toEqual([11, 4])
  })
})

describe('face-down stand-ins', () => {
  it('are never drawn face up, not even at our own seat', () => {
    expect(isKnown(FACE_DOWN, true)).toBe(false)
    expect(isKnown(FACE_DOWN, false)).toBe(false)
  })
})
