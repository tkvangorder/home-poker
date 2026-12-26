import { describe, expect, it } from 'vitest'
import type { Card, GameEvent, Player, Seat, SeatSummary, Table } from '../api/types'
import { initialState, reduce, seatViews, totalPot, viewedTable, type GameState } from './reducer'

const GAME = 'g1'
const TABLE = 't1'
const ts = '2026-12-19T20:00:00Z'

function run(events: GameEvent[], state: GameState = initialState(GAME)) {
  const commands = []
  for (const event of events) {
    const result = reduce(state, event)
    state = result.state
    commands.push(...result.commands)
  }
  return { state, commands }
}

function player(id: string, chips: number, tableId: string | null = TABLE): Player {
  return {
    user: { id, alias: id.toUpperCase(), name: id + ' smith' },
    status: 'ACTIVE',
    chipCount: chips,
    buyInTotal: chips,
    reBuys: 0,
    addOns: 0,
    tableId,
  }
}

function snapshot(players: Player[], gameStreamSeq = 10, tableSeq = 20): GameEvent {
  return {
    eventType: 'game-snapshot',
    timestamp: ts,
    userId: 'alice',
    gameId: GAME,
    gameName: 'Friday',
    status: 'ACTIVE',
    startTime: ts,
    smallBlind: 25,
    bigBlind: 50,
    players,
    tableIds: [TABLE],
    gameStreamSeq,
    tableStreamSeqs: { [TABLE]: tableSeq },
  }
}

function seat(p: Player | null, extra: Partial<Seat> = {}): Seat {
  return {
    status: p ? 'ACTIVE' : 'EMPTY',
    player: p,
    cards: null,
    action: null,
    currentBetAmount: 0,
    isAllIn: false,
    mustPostBlind: false,
    missedBigBlind: false,
    pendingIntent: null,
    ...extra,
  }
}

function tableSnapshot(seats: Seat[], extra: Partial<Table> = {}, streamSeq = 20, dealtIn?: number[]): GameEvent {
  const seatsWithCards = dealtIn ?? seats.flatMap((s, i) => (s.cards?.length ? [i + 1] : []))
  const padded = [...seats]
  while (padded.length < 9) padded.push(seat(null))
  return {
    eventType: 'table-snapshot',
    timestamp: ts,
    userId: 'alice',
    gameId: GAME,
    streamSeq,
    seatsWithCards,
    table: {
      id: TABLE,
      seats: padded,
      status: 'PLAYING',
      handPhase: 'PRE_FLOP_BETTING',
      dealerPosition: 1,
      actionPosition: 2,
      smallBlindPosition: 1,
      bigBlindPosition: 2,
      lastRaiserPosition: null,
      currentBet: 50,
      minimumRaise: 50,
      handNumber: 3,
      phaseStartedAt: ts,
      actionDeadline: ts,
      rebuyDeadline: null,
      communityCards: [],
      pots: [],
      ...extra,
    },
  }
}

const summary = (seatPosition: number, userId: string, chipCount: number, bet = 0): SeatSummary => ({
  seatPosition,
  userId,
  status: 'ACTIVE',
  chipCount,
  currentBetAmount: bet,
})
const ace: Card = { value: 'ACE', suit: 'SPADE' }
const king: Card = { value: 'KING', suit: 'HEART' }

function tableEvent<T extends GameEvent>(seq: number, event: Omit<T, 'timestamp' | 'gameId' | 'tableId' | 'sequenceNumber'>): T {
  return { timestamp: ts, gameId: GAME, tableId: TABLE, sequenceNumber: seq, ...event } as unknown as T
}

describe('snapshots', () => {
  it('asks for every table and the profile pictures after a game snapshot', () => {
    const { commands } = run([snapshot([player('alice', 1000)])])
    expect(commands).toContainEqual({ commandId: 'get-table-state', gameId: GAME, tableId: TABLE })
    expect(commands).toContainEqual({ commandId: 'get-profile-pictures', gameId: GAME })
  })

  it('places players and pads face-up cards from a table snapshot', () => {
    const alice = player('alice', 1000)
    const bob = player('bob', 950)
    const { state } = run([
      snapshot([alice, bob]),
      tableSnapshot([
        seat(alice, { cards: [{ card: ace, showCard: false }, { card: king, showCard: false }] }),
        // Another player's seat lists only cards turned face up.
        seat(bob, { cards: [{ card: king, showCard: true }], currentBetAmount: 50 }),
      ]),
    ])
    expect(state.players.alice.seatPosition).toBe(1)
    expect(state.players.bob.seatPosition).toBe(2)
    const table = state.tables[TABLE]
    expect(table.cards[1].map((c) => c.card)).toEqual([ace, king])
    expect(table.cards[2]).toHaveLength(2)
    expect(table.cards[2][0]).toEqual({ card: king, showCard: true })
    expect(table.cards[2][1].showCard).toBe(false)
    expect(table.callAmount).toBe(0)
    expect(seatViews(state, table)[2].status).toBe('TO_ACT')
  })
})

describe('watching a hand', () => {
  const alice = player('alice', 1000)
  const bob = player('bob', 1000)
  const carol = player('carol', 1000)
  const FACE_DOWN_HAND = [expect.objectContaining({ showCard: false }), expect.objectContaining({ showCard: false })]

  it('shows face-down hands and the board when joining mid-hand', () => {
    const { state } = run([
      snapshot([alice, bob, carol]),
      tableSnapshot(
        [seat(alice), seat(bob, { status: 'FOLDED' }), seat(carol, { status: 'JOINED_WAITING' })],
        { handPhase: 'FLOP_BETTING', communityCards: [ace, king, ace] },
        20,
        [1, 2]
      ),
    ])
    const table = state.tables[TABLE]
    expect(table.cards[1]).toEqual(FACE_DOWN_HAND)
    expect(table.cards[2]).toEqual(FACE_DOWN_HAND)
    expect(table.cards[3]).toBeUndefined()
    expect(table.communityCards).toEqual([ace, king, ace])
  })

  it('sees who is dealt in to a new hand without being sent any hole cards', () => {
    const { state } = run([
      snapshot([alice, bob, carol]),
      tableSnapshot([seat(alice), seat(bob), seat(carol)], { handPhase: 'PREDEAL' }),
      tableEvent(21, {
        eventType: 'hand-started',
        handNumber: 4,
        dealerPosition: 1,
        smallBlindPosition: 1,
        bigBlindPosition: 2,
        smallBlindAmount: 25,
        bigBlindAmount: 50,
        currentBet: 50,
        minimumRaise: 50,
        seats: [summary(1, 'alice', 975, 25), summary(2, 'bob', 950, 50), { ...summary(3, 'carol', 1000), status: 'WAITING' }],
      } as never),
      tableEvent(22, { eventType: 'hand-phase-changed', oldPhase: 'DEAL', newPhase: 'PRE_FLOP_BETTING' } as never),
    ])
    const { cards } = state.tables[TABLE]
    expect(cards[1]).toEqual(FACE_DOWN_HAND)
    expect(cards[2]).toEqual(FACE_DOWN_HAND)
    expect(cards[3]).toBeUndefined()
  })
})

describe('player names', () => {
  it('shows the table name and keeps the real name beside it', () => {
    const alice = player('alice', 1000)
    const { state } = run([snapshot([alice]), tableSnapshot([seat(alice)])])
    expect(seatViews(state, state.tables[TABLE])[1]).toMatchObject({ userId: 'alice', name: 'ALICE', realName: 'alice smith' })
  })

  it('keeps contact details only when the server sends them', () => {
    const plain = snapshot([player('alice', 1000)])
    const contacts = { alice: { email: 'alice@example.com', phone: '555' } }
    const admin = run([{ ...plain, contacts } as GameEvent]).state
    expect(admin.contacts).toEqual(contacts)
    expect(run([plain], admin).state.contacts).toEqual({})
  })

  it('picks up a changed table name when a player reconnects', () => {
    const start = run([snapshot([player('alice', 1000)], 10)]).state
    const { state, commands } = run(
      [{ eventType: 'player-reconnected', timestamp: ts, gameId: GAME, sequenceNumber: 11, userId: 'alice' }],
      start
    )
    expect(commands).toContainEqual({ commandId: 'get-game-state', gameId: GAME })
    const renamed = player('alice', 1000)
    renamed.user.alias = 'Ace'
    expect(run([snapshot([renamed], 11)], state).state.players.alice.name).toBe('Ace')
  })

  it('asks who a player is when they join after the snapshot', () => {
    const { state, commands } = run([
      snapshot([player('alice', 1000)], 10),
      { eventType: 'player-joined', timestamp: ts, gameId: GAME, sequenceNumber: 11, userId: 'bob' },
    ])
    expect(commands).toContainEqual({ commandId: 'get-game-state', gameId: GAME })
    const named = run([snapshot([player('alice', 1000), player('bob', 0, null)], 11)], state).state
    expect(named.players.bob).toMatchObject({ name: 'BOB', realName: 'bob smith' })
    expect(named.log.at(-1)?.text).toBe('BOB joined the game')
  })
})

describe('the log', () => {
  it('names players whose join arrived before the snapshot, and leaves chat alone', () => {
    const { state } = run([
      { eventType: 'player-joined', timestamp: ts, gameId: GAME, sequenceNumber: 9, userId: 'alice' },
      {
        eventType: 'chat-message',
        timestamp: ts,
        gameId: GAME,
        sequenceNumber: 10,
        userId: 'alice',
        message: 'alice is here',
      } as never,
      snapshot([player('alice', 1000)]),
    ])
    expect(state.log.map((entry) => entry.text)).toEqual(['ALICE joined the game', 'alice is here'])
  })
})

describe('sequence numbers', () => {
  it('does not rewind the game stream when a snapshot was taken before events already applied', () => {
    const start = run([snapshot([player('alice', 1000)], 10)]).state
    const after = run([{ eventType: 'player-joined', timestamp: ts, gameId: GAME, sequenceNumber: 11, userId: 'bob' }], start).state
    // A snapshot stamped earlier than events the client already holds must not cause a gap later.
    const { state } = run(
      [snapshot([player('alice', 1000), player('bob', 0, null)], 10), { eventType: 'player-joined', timestamp: ts, gameId: GAME, sequenceNumber: 12, userId: 'carol' }],
      after
    )
    expect(state.streams.resyncGame).toBe(false)
    expect(state.streams.game).toBe(12)
  })

  it('drops a repeated table event', () => {
    const alice = player('alice', 1000)
    const start = run([snapshot([alice]), tableSnapshot([seat(alice)])]).state
    const acted = tableEvent<GameEvent>(21, {
      eventType: 'player-acted',
      seatPosition: 1,
      userId: 'alice',
      action: { type: 'call', amount: 50 },
      chipCount: 950,
      resultingStatus: 'ACTIVE',
      currentBet: 50,
      minimumRaise: 50,
      potTotal: 100,
    } as never)
    const once = run([acted], start).state
    const twice = run([acted], once).state
    expect(once.players.alice.chipCount).toBe(950)
    expect(twice).toBe(once)
  })

  it('asks for the table again when a table event is missed, and ignores the stream until it arrives', () => {
    const alice = player('alice', 1000)
    const start = run([snapshot([alice]), tableSnapshot([seat(alice)])]).state
    const gap = run(
      [tableEvent<GameEvent>(23, { eventType: 'hand-complete', handNumber: 3 } as never)],
      start
    )
    expect(gap.commands).toEqual([{ commandId: 'get-table-state', gameId: GAME, tableId: TABLE }])
    expect(gap.state.tables[TABLE].phase).toBe('PRE_FLOP_BETTING')
    const later = run([tableEvent<GameEvent>(24, { eventType: 'hand-complete', handNumber: 3 } as never)], gap.state)
    expect(later.state.tables[TABLE].phase).toBe('PRE_FLOP_BETTING')
    // The snapshot re-anchors the stream; the next event applies.
    const resumed = run(
      [
        tableSnapshot([seat(alice)], {}, 30),
        tableEvent<GameEvent>(31, { eventType: 'hand-complete', handNumber: 3 } as never),
      ],
      later.state
    )
    expect(resumed.state.tables[TABLE].phase).toBe('HAND_COMPLETE')
  })

  it('never counts hole cards against the table stream', () => {
    const alice = player('alice', 1000)
    const start = run([snapshot([alice]), tableSnapshot([seat(alice)])]).state
    const { state, commands } = run(
      [
        {
          eventType: 'hole-cards-dealt',
          timestamp: ts,
          gameId: GAME,
          tableId: TABLE,
          sequenceNumber: 0,
          userId: 'alice',
          seatPosition: 1,
          cards: [
            { card: ace, showCard: false },
            { card: king, showCard: false },
          ],
          seatsWithCards: [1, 2],
        },
        tableEvent<GameEvent>(21, { eventType: 'hand-complete', handNumber: 3 } as never),
      ],
      start
    )
    expect(commands).toEqual([])
    expect(state.tables[TABLE].phase).toBe('HAND_COMPLETE')
  })
})

describe('a hand', () => {
  it('tracks blinds, hole cards, bets and the pot', () => {
    const alice = player('alice', 1000)
    const bob = player('bob', 1000)
    const start = run([snapshot([alice, bob]), tableSnapshot([seat(alice), seat(bob)], { handPhase: 'PREDEAL' })]).state
    const { state } = run(
      [
        tableEvent(21, { eventType: 'blind-posted', seatPosition: 1, userId: 'alice', blindType: 'SMALL', amountPosted: 25 } as never),
        tableEvent(22, { eventType: 'blind-posted', seatPosition: 2, userId: 'bob', blindType: 'BIG', amountPosted: 50 } as never),
        tableEvent(23, {
          eventType: 'hand-started',
          handNumber: 4,
          dealerPosition: 1,
          smallBlindPosition: 1,
          bigBlindPosition: 2,
          smallBlindAmount: 25,
          bigBlindAmount: 50,
          currentBet: 50,
          minimumRaise: 50,
          seats: [summary(1, 'alice', 975, 25), summary(2, 'bob', 950, 50)],
        } as never),
        {
          eventType: 'hole-cards-dealt',
          timestamp: ts,
          gameId: GAME,
          tableId: TABLE,
          sequenceNumber: 0,
          userId: 'alice',
          seatPosition: 1,
          cards: [
            { card: ace, showCard: false },
            { card: king, showCard: false },
          ],
          seatsWithCards: [1, 2],
        },
        tableEvent(24, {
          eventType: 'action-on-player',
          seatPosition: 1,
          userId: 'alice',
          actionDeadline: ts,
          currentBet: 50,
          minimumRaise: 50,
          callAmount: 25,
          playerChipCount: 975,
          potTotal: 75,
        } as never),
        tableEvent(25, {
          eventType: 'player-acted',
          seatPosition: 1,
          userId: 'alice',
          action: { type: 'raise', amount: 150 },
          chipCount: 850,
          resultingStatus: 'ACTIVE',
          currentBet: 150,
          minimumRaise: 100,
          potTotal: 200,
        } as never),
      ],
      start
    )
    const table = state.tables[TABLE]
    expect(table.handNumber).toBe(4)
    expect(table.seats[1].currentBetAmount).toBe(150)
    expect(table.seats[1].chipCount).toBe(850)
    expect(totalPot(table)).toBe(200)
    expect(table.actions[1]).toEqual({ type: 'raise', amount: 150 })
    expect(table.actionPosition).toBeNull()
    // Bob's cards are placeholders, never a real card.
    expect(table.cards[2].every((c) => !c.showCard)).toBe(true)
    expect(state.players.alice.chipCount).toBe(850)
    expect(state.log.at(-1)?.text).toBe('ALICE raises to $1.50')
  })

  it('credits winners and records shown hands', () => {
    const alice = player('alice', 1000)
    const bob = player('bob', 1000)
    const start = run([
      snapshot([alice, bob]),
      tableSnapshot([seat(alice, { currentBetAmount: 0 }), seat(bob)], {
        handPhase: 'SHOWDOWN',
        pots: [{ amount: 400, seatPositions: [1, 2] }],
      }),
    ]).state
    const { state } = run(
      [
        tableEvent(21, {
          eventType: 'cards-shown',
          seatPosition: 2,
          userId: 'bob',
          cards: [
            { cardIndex: 0, card: ace },
            { cardIndex: 1, card: king },
          ],
          handDescription: 'Ace high',
        } as never),
        tableEvent(22, {
          eventType: 'showdown-result',
          potResults: [
            {
              potIndex: 0,
              potAmount: 400,
              winners: [
                { seatPosition: 2, userId: 'bob', amount: 400, handDescription: 'Ace high', winningCards: [ace, king] },
              ],
            },
          ],
        } as never),
      ],
      start
    )
    const table = state.tables[TABLE]
    expect(table.cards[2].map((c) => c.showCard)).toEqual([true, true])
    expect(table.handDescriptions[2]).toBe('Ace high')
    expect(table.seats[2].chipCount).toBe(1400)
    expect(state.players.bob.chipCount).toBe(1400)
  })

  it('clears a seat when its player leaves', () => {
    const alice = player('alice', 1000)
    const bob = player('bob', 1000)
    const start = run([snapshot([alice, bob]), tableSnapshot([seat(alice), seat(bob)])]).state
    const { state } = run(
      [
        {
          eventType: 'player-left',
          timestamp: ts,
          gameId: GAME,
          sequenceNumber: 11,
          userId: 'bob',
          tableId: TABLE,
          seatPosition: 2,
        },
      ],
      start
    )
    expect(state.tables[TABLE].seats[2]).toBeUndefined()
    expect(state.players.bob.tableId).toBeNull()
  })
})

describe('viewedTable', () => {
  it('shows a watcher the first table', () => {
    const { state } = run([snapshot([player('bob', 1000)])])
    expect(viewedTable(state, 'someone-else')?.tableId).toBe(TABLE)
  })
})
