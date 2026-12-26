import {
  TABLE_STREAM_EVENTS,
  type Card,
  type GameCommand,
  type GameEvent,
  type GameStatus,
  type HandPhase,
  type HandPlayerStatus,
  type PlayerAction,
  type PlayerContact,
  type Pot,
  type PotResult,
  type SeatCard,
  type SeatSummary,
  type TableStatus,
} from '../api/types'
import { displayName } from '../api/rest'
import { describeCards, FACE_DOWN, handName, padToFullHand, withCardsShown } from './cards'
import { formatMoney } from './money'

/**
 * The game as this client knows it, built only from server events. `reduce` is a pure
 * function: whatever it needs to ask the server comes back as commands to send.
 */

export interface RebuyWait {
  deadline: string
  userIds: string[]
}

export interface TableState {
  tableId: string
  numberOfSeats: number
  tableStatus: TableStatus | null
  handNumber: number
  phase: HandPhase | null
  dealerPosition: number | null
  smallBlindPosition: number | null
  bigBlindPosition: number | null
  smallBlindAmount: number
  bigBlindAmount: number
  communityCards: Card[]
  /** Pots from finished betting rounds. Bets on the current street are in the seat summaries. */
  pots: Pot[]
  potTotal: number
  /** Keyed by 1-indexed seat position. */
  seats: Record<number, SeatSummary>
  /** Hole cards by seat. Other players' cards are face-down stand-ins until shown. */
  cards: Record<number, SeatCard[]>
  /** What each seat did last in the current betting round. */
  actions: Record<number, PlayerAction>
  /** A shown hand's description, by seat, when the showdown named it. */
  handDescriptions: Record<number, string>
  actionPosition: number | null
  actionDeadline: string | null
  callAmount: number
  currentBet: number
  minimumRaise: number
  potResults: PotResult[] | null
  rebuy: RebuyWait | null
}

export interface PlayerState {
  userId: string
  /** The table name (alias), which is what the table shows. */
  name: string
  realName?: string
  chipCount: number
  buyInTotal: number
  tableId: string | null
  seatPosition: number | null
  away: boolean
  connected: boolean
}

export type LogKind = 'info' | 'action' | 'win' | 'chat' | 'warning'

export interface LogEntry {
  id: number
  kind: LogKind
  text: string
  time: string
  /** Chat only: who said it. */
  senderId?: string
}

export interface StreamState {
  /** The last sequence number applied on the game stream; null until known. */
  game: number | null
  tables: Record<string, number | null>
  /** Streams whose events are dropped until a snapshot re-anchors them. */
  resyncGame: boolean
  resyncTables: string[]
}

export interface GameState {
  gameId: string
  gameName: string
  status: GameStatus | null
  smallBlind: number
  bigBlind: number
  players: Record<string, PlayerState>
  tables: Record<string, TableState>
  log: LogEntry[]
  /** User ID -> file ID of their profile picture. */
  pictures: Record<string, string>
  /** User ID -> contact details. The server sends them only to an admin; otherwise empty. */
  contacts: Record<string, PlayerContact>
  streams: StreamState
  /** Bumped on every log entry; lets the UI notice new messages cheaply. */
  logSeq: number
}

export interface ReduceResult {
  state: GameState
  commands: GameCommand[]
}

export const DEFAULT_SEATS = 9
const LOG_LIMIT = 400
/** Phases with no hand in play: a seat with no chips here is busted, not all in. */
export const BETWEEN_HANDS: ReadonlyArray<HandPhase | null> = [null, 'WAITING_FOR_PLAYERS', 'PREDEAL', 'HAND_COMPLETE']

export function initialState(gameId: string): GameState {
  return {
    gameId,
    gameName: '',
    status: null,
    smallBlind: 0,
    bigBlind: 0,
    players: {},
    tables: {},
    log: [],
    pictures: {},
    contacts: {},
    streams: { game: null, tables: {}, resyncGame: false, resyncTables: [] },
    logSeq: 0,
  }
}

export function initialTable(tableId: string, game: Pick<GameState, 'smallBlind' | 'bigBlind'>): TableState {
  return {
    tableId,
    numberOfSeats: DEFAULT_SEATS,
    tableStatus: null,
    handNumber: 0,
    phase: null,
    dealerPosition: null,
    smallBlindPosition: null,
    bigBlindPosition: null,
    smallBlindAmount: game.smallBlind,
    bigBlindAmount: game.bigBlind,
    communityCards: [],
    pots: [],
    potTotal: 0,
    seats: {},
    cards: {},
    actions: {},
    handDescriptions: {},
    actionPosition: null,
    actionDeadline: null,
    callAmount: 0,
    currentBet: 0,
    minimumRaise: 0,
    potResults: null,
    rebuy: null,
  }
}

/** Forget where each stream was: after a reconnect the server may have restarted and counts from 1 again. */
export function resetStreams(state: GameState): GameState {
  return { ...state, streams: { game: null, tables: {}, resyncGame: false, resyncTables: [] } }
}

/**
 * Apply one event. Broadcast events are checked against their stream's sequence
 * number first: a repeat is dropped, and a gap drops the event and asks for a snapshot.
 */
export function reduce(state: GameState, event: GameEvent): ReduceResult {
  const gate = checkSequence(state, event)
  if (gate) return gate
  const draft = new Draft(state)
  apply(draft, event)
  return { state: draft.state, commands: draft.commands }
}

function checkSequence(state: GameState, event: GameEvent): ReduceResult | null {
  const seq = event.sequenceNumber ?? 0
  if (seq <= 0 || !('gameId' in event)) return null
  const streams = state.streams
  if (TABLE_STREAM_EVENTS.has(event.eventType) && 'tableId' in event && event.tableId) {
    const tableId = event.tableId
    if (streams.resyncTables.includes(tableId)) return { state, commands: [] }
    const last = streams.tables[tableId] ?? null
    if (last != null && seq <= last) return { state, commands: [] }
    if (last != null && seq > last + 1) {
      return {
        state: { ...state, streams: { ...streams, resyncTables: [...streams.resyncTables, tableId] } },
        commands: [{ commandId: 'get-table-state', gameId: state.gameId, tableId }],
      }
    }
    // Accepted: the reducer below records it.
    return null
  }
  if (streams.resyncGame) return { state, commands: [] }
  const last = streams.game
  if (last != null && seq <= last) return { state, commands: [] }
  if (last != null && seq > last + 1) {
    return {
      state: { ...state, streams: { ...streams, resyncGame: true } },
      commands: [{ commandId: 'get-game-state', gameId: state.gameId }],
    }
  }
  return null
}

/** A copy-on-write helper so each case reads like plain mutation. */
class Draft {
  state: GameState
  commands: GameCommand[] = []
  constructor(state: GameState) {
    this.state = { ...state }
  }
  get gameId() {
    return this.state.gameId
  }
  name(userId: string): string {
    return this.state.players[userId]?.name ?? userId
  }
  /** Lines logged before the snapshot named their players show the user id; swap in the names. */
  renameLog() {
    const named = (text: string) => {
      const space = text.indexOf(' ')
      const head = space < 0 ? text : text.slice(0, space)
      const player = this.state.players[head]
      return player ? player.name + text.slice(head.length) : text
    }
    this.state.log = this.state.log.map((entry) => {
      // Chat is what people typed: never rewrite it.
      if (entry.senderId) return entry
      const text = named(entry.text)
      return text === entry.text ? entry : { ...entry, text }
    })
  }
  table(tableId: string, update: (table: TableState) => Partial<TableState>) {
    const existing = this.state.tables[tableId] ?? initialTable(tableId, this.state)
    this.state.tables = { ...this.state.tables, [tableId]: { ...existing, ...update(existing) } }
  }
  player(userId: string, update: (player: PlayerState) => Partial<PlayerState>) {
    const existing: PlayerState = this.state.players[userId] ?? {
      userId,
      name: userId,
      chipCount: 0,
      buyInTotal: 0,
      tableId: null,
      seatPosition: null,
      away: false,
      connected: true,
    }
    this.state.players = { ...this.state.players, [userId]: { ...existing, ...update(existing) } }
  }
  log(kind: LogKind, text: string, senderId?: string) {
    const id = this.state.logSeq + 1
    this.state.logSeq = id
    const entry: LogEntry = { id, kind, text, time: new Date().toISOString(), senderId }
    const log = [...this.state.log, entry]
    this.state.log = log.length > LOG_LIMIT ? log.slice(log.length - LOG_LIMIT) : log
  }
  send(command: GameCommand) {
    this.commands.push(command)
  }
  seen(event: GameEvent) {
    const seq = event.sequenceNumber ?? 0
    if (seq <= 0) return
    const streams = this.state.streams
    if (TABLE_STREAM_EVENTS.has(event.eventType) && 'tableId' in event && event.tableId) {
      this.state.streams = { ...streams, tables: { ...streams.tables, [event.tableId]: seq } }
    } else {
      this.state.streams = { ...streams, game: seq }
    }
  }
  /** Keep a player's seat in step with a table's seat summaries. */
  syncSeats(tableId: string, summaries: SeatSummary[]) {
    for (const s of summaries) {
      if (!s.userId) continue
      this.player(s.userId, () => ({ tableId, seatPosition: s.seatPosition, chipCount: s.chipCount }))
    }
  }
}

function toMap<T extends { seatPosition: number }>(list: T[]): Record<number, T> {
  const map: Record<number, T> = {}
  for (const item of list) map[item.seatPosition] = item
  return map
}

function without<T>(record: Record<number, T>, key: number): Record<number, T> {
  const copy = { ...record }
  delete copy[key]
  return copy
}

/** Everyone in the hand holds two cards: face-down stand-ins for the hands we were not sent. */
function withHandsDealt(table: TableState): Record<number, SeatCard[]> {
  const cards = { ...table.cards }
  for (const seat of Object.values(table.seats)) {
    if (seat.status !== 'WAITING' && !cards[seat.seatPosition]) cards[seat.seatPosition] = [FACE_DOWN, FACE_DOWN]
  }
  return cards
}

function withoutRebuyer(rebuy: RebuyWait | null, userId: string): RebuyWait | null {
  if (!rebuy || !rebuy.userIds.includes(userId)) return rebuy
  const userIds = rebuy.userIds.filter((id) => id !== userId)
  return userIds.length ? { ...rebuy, userIds } : null
}

export function describeAction(action: PlayerAction): string {
  switch (action.type) {
    case 'fold':
      return 'folds'
    case 'check':
      return 'checks'
    case 'call':
      return 'calls ' + formatMoney(action.amount)
    case 'bet':
      return 'bets ' + formatMoney(action.amount)
    case 'raise':
      return 'raises to ' + formatMoney(action.amount)
  }
}

function apply(d: Draft, event: GameEvent) {
  d.seen(event)
  switch (event.eventType) {
    case 'game-status-changed':
      d.state.status = event.newStatus
      d.log('info', statusLine(event.newStatus))
      break

    case 'game-message':
      d.log('info', event.message)
      break

    case 'chat-message':
      d.log('chat', event.message, event.userId)
      break

    case 'user-message':
      d.log(event.severity === 'INFO' ? 'info' : 'warning', event.message)
      break

    case 'system-error':
      d.log('warning', event.message || 'The server could not handle that.')
      break

    case 'player-joined': {
      const known = event.userId in d.state.players
      d.player(event.userId, () => ({ connected: true }))
      // The event carries only the user ID: ask for a snapshot to learn their names (pictures
      // follow it). Before the first snapshot there is already one on its way.
      if (!known && d.state.streams.game != null) d.send({ commandId: 'get-game-state', gameId: d.gameId })
      d.log('info', d.name(event.userId) + ' joined the game')
      break
    }

    case 'player-seated':
      d.player(event.userId, () => ({ tableId: event.tableId }))
      d.table(event.tableId, () => ({}))
      // The event names the table but not the seat: ask for the table to place them.
      d.send({ commandId: 'get-table-state', gameId: d.gameId, tableId: event.tableId })
      break

    case 'player-unseated':
      d.player(event.userId, () => ({ tableId: null, seatPosition: null }))
      d.table(event.tableId, (t) => ({
        seats: without(t.seats, event.seatPosition),
        cards: without(t.cards, event.seatPosition),
        rebuy: withoutRebuyer(t.rebuy, event.userId),
      }))
      d.log('info', d.name(event.userId) + ' gave up their seat')
      break

    case 'player-left':
      d.player(event.userId, () => ({ tableId: null, seatPosition: null, away: false }))
      if (event.tableId != null && event.seatPosition != null) {
        const position = event.seatPosition
        d.table(event.tableId, (t) => ({
          seats: without(t.seats, position),
          cards: without(t.cards, position),
          actions: without(t.actions, position),
          rebuy: withoutRebuyer(t.rebuy, event.userId),
        }))
      }
      // The server's own game message says who left.
      break

    case 'player-buy-in': {
      const player = d.state.players[event.userId]
      d.player(event.userId, (p) => ({ chipCount: event.newChipCount, buyInTotal: p.buyInTotal + event.amount }))
      if (player?.tableId) {
        d.table(player.tableId, (t) => {
          const seat = player.seatPosition != null ? t.seats[player.seatPosition] : undefined
          // Between hands the new stack is the seat's stack. Mid-hand the seat keeps the chips in play.
          const restack = seat && (BETWEEN_HANDS.includes(t.phase) || seat.status === 'WAITING')
          return {
            rebuy: withoutRebuyer(t.rebuy, event.userId),
            seats: restack ? { ...t.seats, [seat.seatPosition]: { ...seat, chipCount: event.newChipCount } } : t.seats,
          }
        })
      }
      d.log('info', `${d.name(event.userId)} bought in for ${formatMoney(event.amount)}`)
      break
    }

    case 'player-away-changed':
      d.player(event.userId, () => ({ away: event.away }))
      d.log('info', d.name(event.userId) + (event.away ? ' is away' : ' is back'))
      break

    case 'player-moved-tables':
      d.player(event.userId, () => ({ tableId: event.toTableId, seatPosition: null }))
      d.table(event.toTableId, () => ({}))
      d.send({ commandId: 'get-table-state', gameId: d.gameId, tableId: event.toTableId })
      d.log('info', d.name(event.userId) + ' moved to another table')
      break

    case 'player-disconnected':
      d.player(event.userId, () => ({ connected: false }))
      d.log('info', d.name(event.userId) + ' disconnected')
      break

    case 'player-reconnected':
      d.player(event.userId, () => ({ connected: true }))
      d.log('info', d.name(event.userId) + ' reconnected')
      // They may have changed their profile while away. Before the first snapshot there is
      // already one on its way.
      if (d.state.streams.game != null) d.send({ commandId: 'get-game-state', gameId: d.gameId })
      break

    case 'admin-viewing-replay':
      d.log('warning', `${event.adminAlias} (admin) is reviewing hand #${event.handNumber}, hole cards included`)
      break

    case 'table-status-changed':
      d.table(event.tableId, () => ({ tableStatus: event.newStatus }))
      break

    case 'hand-phase-changed':
      d.table(event.tableId, (t) => ({
        phase: event.newPhase,
        // Hole cards are announced only to the players who got them, and before this phase. Anyone
        // else at the table still has to see who was dealt in.
        cards: event.newPhase === 'PRE_FLOP_BETTING' ? withHandsDealt(t) : t.cards,
        // The wait for rebuys lasts exactly as long as PREDEAL does.
        rebuy: event.newPhase === 'PREDEAL' ? t.rebuy : null,
      }))
      break

    case 'waiting-for-players':
      d.table(event.tableId, () => ({ phase: 'WAITING_FOR_PLAYERS', rebuy: null }))
      break

    case 'waiting-for-rebuys':
      d.table(event.tableId, () => ({
        phase: 'PREDEAL',
        rebuy: { deadline: event.deadline, userIds: event.userIds },
      }))
      break

    case 'blind-posted':
      d.table(event.tableId, (t) => {
        const prior = t.seats[event.seatPosition]
        if (!prior) return {}
        return {
          seats: {
            ...t.seats,
            [event.seatPosition]: {
              ...prior,
              chipCount: prior.chipCount - event.amountPosted,
              currentBetAmount: prior.currentBetAmount + event.amountPosted,
            },
          },
        }
      })
      break

    case 'hand-started':
      d.table(event.tableId, () => ({
        handNumber: event.handNumber,
        dealerPosition: event.dealerPosition,
        smallBlindPosition: event.smallBlindPosition,
        bigBlindPosition: event.bigBlindPosition,
        smallBlindAmount: event.smallBlindAmount,
        bigBlindAmount: event.bigBlindAmount,
        currentBet: event.currentBet,
        minimumRaise: event.minimumRaise,
        communityCards: [],
        pots: [],
        potTotal: 0,
        // Cards are going out. (PREDEAL would mean the deal is on hold.)
        phase: 'DEAL',
        rebuy: null,
        potResults: null,
        seats: toMap(event.seats),
        cards: {},
        actions: {},
        handDescriptions: {},
        actionPosition: null,
        actionDeadline: null,
        callAmount: 0,
      }))
      d.syncSeats(event.tableId, event.seats)
      d.log('info', `Hand #${event.handNumber}`)
      break

    case 'hole-cards-dealt':
      d.table(event.tableId, (t) => {
        const cards = { ...t.cards, [event.seatPosition]: event.cards }
        for (const position of event.seatsWithCards ?? []) {
          if (!cards[position]) cards[position] = [FACE_DOWN, FACE_DOWN]
        }
        return { cards }
      })
      break

    case 'community-cards-dealt':
      d.table(event.tableId, (t) => ({
        communityCards: event.allCommunityCards,
        // An all-in run-out deals its streets inside the showdown: stay there.
        phase: t.phase === 'SHOWDOWN' ? t.phase : event.phase,
      }))
      break

    case 'player-acted':
      d.table(event.tableId, (t) => {
        const prior = t.seats[event.seatPosition]
        const seats = prior
          ? {
              ...t.seats,
              [event.seatPosition]: {
                ...prior,
                status: event.resultingStatus,
                chipCount: event.chipCount,
                // The event has no bet amount: the chips that left the stack went in front of the seat.
                currentBetAmount: prior.currentBetAmount + (prior.chipCount - event.chipCount),
              },
            }
          : t.seats
        return {
          seats,
          actions: { ...t.actions, [event.seatPosition]: event.action },
          currentBet: event.currentBet,
          minimumRaise: event.minimumRaise,
          potTotal: event.potTotal,
          actionPosition: t.actionPosition === event.seatPosition ? null : t.actionPosition,
          actionDeadline: t.actionPosition === event.seatPosition ? null : t.actionDeadline,
        }
      })
      d.player(event.userId, () => ({ chipCount: event.chipCount }))
      d.log(
        'action',
        `${d.name(event.userId)} ${describeAction(event.action)}${event.resultingStatus === 'ALL_IN' ? ' (all in)' : ''}`
      )
      break

    case 'player-timed-out':
      d.log('info', `${d.name(event.userId)} ran out of time`)
      break

    case 'action-on-player':
      d.table(event.tableId, () => ({
        actionPosition: event.seatPosition,
        actionDeadline: event.actionDeadline,
        currentBet: event.currentBet,
        minimumRaise: event.minimumRaise,
        callAmount: event.callAmount,
        potTotal: event.potTotal,
      }))
      break

    case 'betting-round-complete':
      d.table(event.tableId, (t) => ({
        pots: event.pots,
        potTotal: event.potTotal,
        seats: toMap(event.seats),
        // A fold stays on show for the rest of the hand; the street's other actions are done.
        actions: Object.fromEntries(Object.entries(t.actions).filter(([, a]) => a.type === 'fold')),
        actionPosition: null,
        actionDeadline: null,
        callAmount: 0,
        currentBet: 0,
      }))
      d.syncSeats(event.tableId, event.seats)
      break

    case 'cards-shown':
      d.table(event.tableId, (t) => ({
        cards: { ...t.cards, [event.seatPosition]: withCardsShown(t.cards[event.seatPosition], event.cards) },
        handDescriptions: event.handDescription
          ? { ...t.handDescriptions, [event.seatPosition]: handName(event.handDescription) }
          : t.handDescriptions,
      }))
      d.log(
        'info',
        `${d.name(event.userId)} shows ${describeCards(event.cards.map((c) => c.card))}${
          event.handDescription ? ` (${handName(event.handDescription)})` : ''
        }`
      )
      break

    case 'showdown-result': {
      // Credit the winnings now: the stack should grow as the pot is pushed, and an
      // all-in winner must not look busted until the next hand starts.
      const won: Record<string, number> = {}
      for (const pot of event.potResults) {
        for (const w of pot.winners) won[w.userId] = (won[w.userId] ?? 0) + w.amount
      }
      d.table(event.tableId, (t) => {
        const seats = { ...t.seats }
        for (const pot of event.potResults) {
          for (const w of pot.winners) {
            const seat = seats[w.seatPosition]
            if (seat) seats[w.seatPosition] = { ...seat, chipCount: seat.chipCount + w.amount, currentBetAmount: 0 }
          }
        }
        for (const [position, seat] of Object.entries(seats)) {
          if (seat.currentBetAmount) seats[Number(position)] = { ...seat, currentBetAmount: 0 }
        }
        return { potResults: event.potResults, seats, actionPosition: null, actionDeadline: null }
      })
      for (const [userId, amount] of Object.entries(won)) {
        d.player(userId, (p) => ({ chipCount: p.chipCount + amount }))
      }
      for (const pot of event.potResults) {
        for (const w of pot.winners) {
          d.log(
            'win',
            `${d.name(w.userId)} wins ${formatMoney(w.amount)}${w.handDescription ? ` with ${handName(w.handDescription)}` : ''}`
          )
        }
      }
      break
    }

    case 'hand-complete':
      d.table(event.tableId, () => ({
        phase: 'HAND_COMPLETE',
        actionPosition: null,
        actionDeadline: null,
        callAmount: 0,
      }))
      break

    case 'player-emoted':
    case 'item-thrown':
      // Cosmetic: the table animates these straight from the event stream.
      break

    case 'game-snapshot': {
      d.state.status = event.status
      d.state.gameName = event.gameName
      d.state.smallBlind = event.smallBlind
      d.state.bigBlind = event.bigBlind
      const previous = d.state.players
      const players: Record<string, PlayerState> = {}
      for (const p of event.players) {
        const before = previous[p.user.id]
        players[p.user.id] = {
          userId: p.user.id,
          name: displayName(p.user),
          realName: p.user.name,
          chipCount: p.chipCount,
          buyInTotal: p.buyInTotal ?? 0,
          tableId: p.status === 'OUT' ? null : p.tableId,
          seatPosition: p.tableId && p.tableId === before?.tableId ? (before.seatPosition ?? null) : null,
          away: p.status === 'AWAY' && p.tableId != null,
          connected: before?.connected ?? true,
        }
      }
      d.state.players = players
      d.state.contacts = event.contacts ?? {}
      d.renameLog()
      const tables: Record<string, TableState> = {}
      for (const tableId of event.tableIds) {
        const existing = d.state.tables[tableId] ?? initialTable(tableId, d.state)
        tables[tableId] = existing.bigBlindAmount
          ? existing
          : { ...existing, smallBlindAmount: event.smallBlind, bigBlindAmount: event.bigBlind }
        d.send({ commandId: 'get-table-state', gameId: d.gameId, tableId })
      }
      d.state.tables = tables
      // Events stamped in the same server tick can reach us before the snapshot and are
      // already in it, so never move a stream backwards.
      const tableSeqs = { ...d.state.streams.tables }
      for (const [id, seq] of Object.entries(event.tableStreamSeqs ?? {})) tableSeqs[id] = later(tableSeqs[id], seq)
      d.state.streams = {
        game: later(d.state.streams.game, event.gameStreamSeq),
        tables: tableSeqs,
        resyncGame: false,
        resyncTables: d.state.streams.resyncTables,
      }
      d.send({ commandId: 'get-profile-pictures', gameId: d.gameId })
      break
    }

    case 'table-snapshot': {
      const t = event.table
      const cards: Record<number, SeatCard[]> = {}
      const seats: Record<number, SeatSummary> = {}
      const actions: Record<number, PlayerAction> = {}
      const inHand = !BETWEEN_HANDS.includes(t.handPhase)
      t.seats.forEach((seat, i) => {
        const position = i + 1
        // Another seat lists only its face-up cards: pad back to a full hand.
        if (event.seatsWithCards.includes(position)) cards[position] = padToFullHand(seat.cards ?? [])
        if (seat.action) actions[position] = seat.action
        if (seat.status === 'EMPTY' || !seat.player) return
        const status: HandPlayerStatus = seat.isAllIn
          ? 'ALL_IN'
          : seat.status === 'FOLDED'
            ? 'FOLDED'
            : seat.status === 'JOINED_WAITING' && inHand
              ? 'WAITING'
              : t.actionPosition === position
                ? 'TO_ACT'
                : 'ACTIVE'
        seats[position] = {
          seatPosition: position,
          userId: seat.player.user.id,
          status,
          chipCount: seat.player.chipCount,
          currentBetAmount: seat.currentBetAmount,
        }
      })
      // A client that joins while the table waits for rebuys gets no waiting-for-rebuys event.
      const rebuyUserIds = t.seats
        .filter((s) => s.player?.status === 'BUYING_IN' && s.player.chipCount <= 0)
        .map((s) => s.player!.user.id)
      const actionSeat = t.actionPosition != null ? t.seats[t.actionPosition - 1] : undefined
      d.table(t.id, (existing) => ({
        numberOfSeats: t.seats.length || DEFAULT_SEATS,
        tableStatus: t.status,
        handNumber: t.handNumber,
        phase: t.handPhase,
        dealerPosition: t.dealerPosition,
        smallBlindPosition: t.smallBlindPosition,
        bigBlindPosition: t.bigBlindPosition,
        communityCards: t.communityCards ?? [],
        pots: t.pots ?? [],
        potTotal: (t.pots ?? []).reduce((sum, p) => sum + p.amount, 0),
        seats,
        cards,
        actions,
        // A snapshot does not repeat hand descriptions; keep any we heard for this hand.
        handDescriptions: existing.handNumber === t.handNumber ? existing.handDescriptions : {},
        potResults: existing.handNumber === t.handNumber ? existing.potResults : null,
        actionPosition: t.actionPosition,
        actionDeadline: t.actionDeadline,
        currentBet: t.currentBet,
        minimumRaise: t.minimumRaise,
        callAmount: actionSeat ? Math.max(0, t.currentBet - actionSeat.currentBetAmount) : 0,
        rebuy:
          t.handPhase === 'PREDEAL' && t.rebuyDeadline && rebuyUserIds.length
            ? { deadline: t.rebuyDeadline, userIds: rebuyUserIds }
            : null,
      }))
      t.seats.forEach((seat, i) => {
        if (!seat.player) return
        const user = seat.player.user
        d.player(user.id, () => ({
          name: displayName(user),
          realName: user.name,
          tableId: t.id,
          seatPosition: i + 1,
        }))
      })
      // A player the snapshot no longer seats at this table has left it.
      for (const p of Object.values(d.state.players)) {
        if (p.tableId === t.id && p.seatPosition != null && !t.seats[p.seatPosition - 1]?.player) {
          d.player(p.userId, () => ({ seatPosition: null }))
        }
      }
      const streams = d.state.streams
      d.state.streams = {
        ...streams,
        // After a gap the stream restarts at the snapshot; otherwise it never moves backwards.
        tables: {
          ...streams.tables,
          [t.id]: streams.resyncTables.includes(t.id) ? (event.streamSeq ?? null) : later(streams.tables[t.id], event.streamSeq),
        },
        resyncTables: streams.resyncTables.filter((id) => id !== t.id),
      }
      break
    }

    case 'profile-pictures': {
      // The answer covers this game's players: one missing from it has no picture.
      const pictures = { ...d.state.pictures }
      for (const userId of Object.keys(d.state.players)) delete pictures[userId]
      d.state.pictures = { ...pictures, ...event.pictureFileIds }
      break
    }
  }
}

function later(current: number | null | undefined, snapshot: number | null | undefined): number | null {
  if (snapshot == null) return current ?? null
  return current == null ? snapshot : Math.max(current, snapshot)
}

function statusLine(status: GameStatus): string {
  switch (status) {
    case 'SEATING':
      return 'Seating is open. Buy in to take a seat.'
    case 'ACTIVE':
      return 'The game is live.'
    case 'PAUSED':
      return 'The game is paused.'
    case 'COMPLETED':
      return 'The game is over.'
    default:
      return 'The game is ' + status.toLowerCase()
  }
}

// ---------- Selectors ----------

export interface SeatView {
  position: number
  userId: string
  name: string
  realName: string | undefined
  chipCount: number
  bet: number
  status: HandPlayerStatus
  cards: SeatCard[] | undefined
  action: PlayerAction | undefined
  away: boolean
  connected: boolean
  handDescription: string | undefined
}

/** Who sits where, with everything a seat needs to draw itself. */
export function seatViews(game: GameState, table: TableState): Record<number, SeatView> {
  const views: Record<number, SeatView> = {}
  const claimed = new Set<number>()
  for (const summary of Object.values(table.seats)) {
    if (!summary.userId) continue
    const player = game.players[summary.userId]
    claimed.add(summary.seatPosition)
    views[summary.seatPosition] = {
      position: summary.seatPosition,
      userId: summary.userId,
      name: player?.name ?? summary.userId,
      realName: player?.realName,
      chipCount: summary.chipCount,
      bet: summary.currentBetAmount,
      status: table.actionPosition === summary.seatPosition ? 'TO_ACT' : summary.status,
      cards: table.cards[summary.seatPosition],
      action: table.actions[summary.seatPosition],
      away: player?.away ?? false,
      connected: player?.connected ?? true,
      handDescription: table.handDescriptions[summary.seatPosition],
    }
  }
  // A player the table placed but no seat summary lists yet (seated before the first hand).
  for (const p of Object.values(game.players)) {
    if (p.tableId !== table.tableId || p.seatPosition == null || claimed.has(p.seatPosition)) continue
    views[p.seatPosition] = {
      position: p.seatPosition,
      userId: p.userId,
      name: p.name,
      realName: p.realName,
      chipCount: p.chipCount,
      bet: 0,
      status: 'WAITING',
      cards: undefined,
      action: undefined,
      away: p.away,
      connected: p.connected,
      handDescription: undefined,
    }
  }
  return views
}

/** Chips in the middle: earlier streets' pots plus every bet on this street. */
export function totalPot(table: TableState): number {
  const pots = table.pots.reduce((sum, p) => sum + p.amount, 0)
  const bets = Object.values(table.seats).reduce((sum, s) => sum + s.currentBetAmount, 0)
  return pots + bets
}

/** The table to show: the player's own, or the first one when they are only watching. */
export function viewedTable(game: GameState, userId: string): TableState | null {
  const mine = game.players[userId]?.tableId
  if (mine && game.tables[mine]) return game.tables[mine]
  const ids = Object.keys(game.tables).sort()
  return ids.length ? game.tables[ids[0]] : null
}
