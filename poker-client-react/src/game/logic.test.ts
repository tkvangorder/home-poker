import { describe, expect, it } from 'vitest'
import { Choreographer, type CardSlot } from '../table/choreography'
import { betOptions, betOrRaise, checkOrCall, potSized } from './betting'
import { buyInPrompt, shouldGiveUpSeat } from './buyIn'
import { cardIndex, cardParts, handName } from './cards'
import { formatMoney, parseDollars } from './money'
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
