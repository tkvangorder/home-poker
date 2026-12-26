/**
 * The poker server's wire format. The canonical reference is
 * poker-server/src/main/resources/static/command-event-spec.md.
 *
 * Seat positions are 1-indexed (1..numberOfSeats). Every amount is in cents.
 */

// ---------- Cards ----------

export type CardValue =
  | 'TWO' | 'THREE' | 'FOUR' | 'FIVE' | 'SIX' | 'SEVEN' | 'EIGHT'
  | 'NINE' | 'TEN' | 'JACK' | 'QUEEN' | 'KING' | 'ACE'
export type CardSuit = 'CLUB' | 'DIAMOND' | 'HEART' | 'SPADE'

export interface Card {
  value: CardValue
  suit: CardSuit
}

export interface SeatCard {
  card: Card
  /** Face up for the whole table. */
  showCard: boolean
}

// ---------- Users ----------

export interface User {
  id: string
  name?: string
  alias?: string
  email?: string
  phone?: string
  roles?: string[]
}

/** A user as the user administration sees them. The server gives these only to an admin. */
export interface UserAccount {
  id: string
  alias: string | null
  name: string | null
  email: string | null
  phone: string | null
  roles: string[]
  locked: boolean
  /** An admin by the server's configuration, who cannot be changed. */
  configuredAdmin: boolean
}

/** How to reach a player. The server sends these only to an admin. */
export interface PlayerContact {
  email?: string | null
  phone?: string | null
}

/** The signed-in user, with the token the server issued. */
export interface Session extends User {
  token: string
}

export interface RegisterUserRequest {
  loginId: string
  password: string
  name?: string
  alias?: string
  email?: string
  phone?: string
  serverPasscode?: string
}

// ---------- Games ----------

export type GameStatus = 'SCHEDULED' | 'SEATING' | 'ACTIVE' | 'BALANCING' | 'PAUSED' | 'COMPLETED'
export type PlayerStatus = 'ACTIVE' | 'AWAY' | 'BUYING_IN' | 'OUT' | 'REGISTERED' | 'OBSERVER'
export type TableStatus = 'PLAYING' | 'PAUSE_AFTER_HAND' | 'PAUSED'
export type SeatStatus = 'ACTIVE' | 'FOLDED' | 'JOINED_WAITING' | 'EMPTY'
export type HandPhase =
  | 'WAITING_FOR_PLAYERS'
  | 'PREDEAL'
  | 'DEAL'
  | 'PRE_FLOP_BETTING'
  | 'FLOP'
  | 'FLOP_BETTING'
  | 'TURN'
  | 'TURN_BETTING'
  | 'RIVER'
  | 'RIVER_BETTING'
  | 'SHOWDOWN'
  | 'HAND_COMPLETE'
export type HandPlayerStatus = 'WAITING' | 'ACTIVE' | 'TO_ACT' | 'FOLDED' | 'ALL_IN' | 'SITTING_OUT'

export interface Player {
  user: User
  status: PlayerStatus
  chipCount: number
  buyInTotal: number
  reBuys: number
  addOns: number
  tableId: string | null
  awayTimeouts?: number
}

export interface Pot {
  amount: number
  seatPositions: number[]
}

export interface Seat {
  status: SeatStatus
  player: Player | null
  cards: SeatCard[] | null
  action: PlayerAction | null
  currentBetAmount: number
  isAllIn: boolean
  mustPostBlind: boolean
  missedBigBlind: boolean
  pendingIntent: PlayerAction | null
}

export interface Table {
  id: string
  seats: Seat[]
  status: TableStatus
  handPhase: HandPhase
  dealerPosition: number | null
  actionPosition: number | null
  smallBlindPosition: number | null
  bigBlindPosition: number | null
  lastRaiserPosition: number | null
  currentBet: number
  minimumRaise: number
  handNumber: number
  phaseStartedAt: string | null
  actionDeadline: string | null
  rebuyDeadline: string | null
  communityCards: Card[]
  pots: Pot[]
}

export interface SeatSummary {
  seatPosition: number
  userId: string | null
  status: HandPlayerStatus
  chipCount: number
  currentBetAmount: number
}

/** What `/cash-games` returns. */
export interface CashGameDetails {
  id: string
  name: string
  type: string
  status: GameStatus
  startTime: string
  maxBuyIn: number
  owner: User
  smallBlind: number
  bigBlind: number
  players?: Player[]
}

export interface CashGameConfiguration {
  name: string
  gameType: 'TEXAS_HOLDEM'
  startTime: string
  maxBuyIn: number
  smallBlind: number
  bigBlind: number
}

// ---------- Commands ----------

export type PlayerAction =
  | { type: 'fold' }
  | { type: 'check' }
  | { type: 'call'; amount: number }
  | { type: 'bet'; amount: number }
  | { type: 'raise'; amount: number }

type GameScoped<C extends string, Extra = object> = { commandId: C; gameId: string } & Extra
type TableScoped<C extends string, Extra = object> = GameScoped<C, { tableId: string } & Extra>

export type GameCommand =
  | GameScoped<'join-game'>
  | GameScoped<'start-game'>
  | GameScoped<'pause-game'>
  | GameScoped<'resume-game'>
  | GameScoped<'end-game'>
  | GameScoped<'buy-in', { amount: number }>
  | GameScoped<'leave-game'>
  | GameScoped<'give-up-seat'>
  | GameScoped<'im-back'>
  | GameScoped<'get-game-state'>
  | GameScoped<'get-profile-pictures'>
  | GameScoped<'send-chat-message', { message: string }>
  | TableScoped<'player-action-command', { action: PlayerAction }>
  | TableScoped<'player-intent', { action: PlayerAction }>
  | TableScoped<'show-cards', { cardIndexes?: number[] }>
  | TableScoped<'send-emote', { emote: string }>
  | TableScoped<'throw-item', { item: string; targetUserId: string }>
  | TableScoped<'post-blind'>
  | TableScoped<'get-table-state'>

/** The longest chat message the server accepts. */
export const MAX_CHAT_LENGTH = 500

// ---------- Events ----------

interface Base<T extends string> {
  eventType: T
  timestamp: string
  /** Broadcast events only; 0 on user events. */
  sequenceNumber?: number
}
interface GameBase<T extends string> extends Base<T> {
  gameId: string
}
interface TableBase<T extends string> extends GameBase<T> {
  tableId: string
}

export interface Winner {
  seatPosition: number
  userId: string
  amount: number
  handDescription: string
  winningCards: Card[]
}
export interface PotResult {
  potIndex: number
  potAmount: number
  winners: Winner[]
}
export interface ShownCard {
  cardIndex: number
  card: Card
}

export type GameEvent =
  | (GameBase<'game-status-changed'> & { oldStatus: GameStatus; newStatus: GameStatus })
  | (GameBase<'game-message'> & { message: string })
  | (GameBase<'chat-message'> & { userId: string; message: string })
  | (GameBase<'player-buy-in'> & { userId: string; amount: number; newChipCount: number })
  | (GameBase<'player-joined'> & { userId: string })
  | (GameBase<'player-seated'> & { userId: string; tableId: string })
  | (GameBase<'player-unseated'> & { userId: string; tableId: string; seatPosition: number })
  | (GameBase<'player-left'> & { userId: string; tableId: string | null; seatPosition: number | null })
  | (GameBase<'player-away-changed'> & { userId: string; away: boolean })
  | (GameBase<'player-moved-tables'> & { userId: string; fromTableId: string | null; toTableId: string })
  | (GameBase<'player-disconnected'> & { userId: string })
  | (GameBase<'player-reconnected'> & { userId: string })
  | (GameBase<'admin-viewing-replay'> & {
      adminUserId: string
      adminAlias: string
      tableId: string
      handNumber: number
    })
  | (TableBase<'table-status-changed'> & { oldStatus: TableStatus; newStatus: TableStatus })
  | (TableBase<'hand-phase-changed'> & { oldPhase: HandPhase; newPhase: HandPhase })
  | (TableBase<'waiting-for-players'> & { activePlayers: number; seatedPlayers: number })
  | (TableBase<'waiting-for-rebuys'> & { userIds: string[]; deadline: string })
  | (TableBase<'hand-started'> & {
      handNumber: number
      dealerPosition: number
      smallBlindPosition: number
      bigBlindPosition: number
      smallBlindAmount: number
      bigBlindAmount: number
      currentBet: number
      minimumRaise: number
      seats: SeatSummary[]
    })
  | (TableBase<'blind-posted'> & {
      seatPosition: number
      userId: string
      blindType: 'SMALL' | 'BIG'
      amountPosted: number
    })
  | (TableBase<'hole-cards-dealt'> & {
      userId: string
      seatPosition: number
      cards: SeatCard[]
      seatsWithCards: number[]
    })
  | (TableBase<'community-cards-dealt'> & { cards: Card[]; phase: HandPhase; allCommunityCards: Card[] })
  | (TableBase<'player-acted'> & {
      seatPosition: number
      userId: string
      action: PlayerAction
      chipCount: number
      resultingStatus: HandPlayerStatus
      currentBet: number
      minimumRaise: number
      potTotal: number
    })
  | (TableBase<'player-timed-out'> & { seatPosition: number; userId: string; defaultAction: PlayerAction })
  | (TableBase<'action-on-player'> & {
      seatPosition: number
      userId: string
      actionDeadline: string
      currentBet: number
      minimumRaise: number
      callAmount: number
      playerChipCount: number
      potTotal: number
    })
  | (TableBase<'betting-round-complete'> & {
      completedPhase: HandPhase
      pots: Pot[]
      seats: SeatSummary[]
      potTotal: number
    })
  | (TableBase<'cards-shown'> & {
      seatPosition: number
      userId: string
      cards: ShownCard[]
      handDescription: string | null
    })
  | (TableBase<'showdown-result'> & { potResults: PotResult[] })
  | (TableBase<'hand-complete'> & { handNumber: number })
  | (TableBase<'player-emoted'> & { seatPosition: number; userId: string; emote: string })
  | (TableBase<'item-thrown'> & {
      seatPosition: number
      userId: string
      targetSeatPosition: number
      targetUserId: string
      item: string
      cooldownSeconds: number
    })
  | (Base<'user-message'> & { userId: string; severity: 'INFO' | 'WARNING' | 'ERROR'; message: string })
  | (Base<'game-snapshot'> & {
      userId: string
      gameId: string
      gameName: string
      status: GameStatus
      startTime: string
      smallBlind: number
      bigBlind: number
      players: Player[]
      tableIds: string[]
      gameStreamSeq: number
      tableStreamSeqs: Record<string, number>
      /** By user ID; absent unless this user is an admin. */
      contacts?: Record<string, PlayerContact>
    })
  | (Base<'table-snapshot'> & { userId: string; gameId: string; table: Table; seatsWithCards: number[]; streamSeq: number })
  | (Base<'profile-pictures'> & { userId: string; gameId: string; pictureFileIds: Record<string, string> })
  | (Base<'system-error'> & { message: string })

export type EventOf<T extends GameEvent['eventType']> = Extract<GameEvent, { eventType: T }>

/** Events stamped from a table's stream. Every other stamped event is on the game stream. */
export const TABLE_STREAM_EVENTS: ReadonlySet<string> = new Set([
  'table-status-changed',
  'hand-phase-changed',
  'waiting-for-players',
  'waiting-for-rebuys',
  'hand-started',
  'blind-posted',
  'community-cards-dealt',
  'player-acted',
  'player-timed-out',
  'action-on-player',
  'betting-round-complete',
  'cards-shown',
  'showdown-result',
  'hand-complete',
  'player-emoted',
  'item-thrown',
])
