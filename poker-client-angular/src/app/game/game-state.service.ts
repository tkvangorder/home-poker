import { inject, Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable, Subject, Subscription } from 'rxjs';
import { distinctUntilChanged, filter, map } from 'rxjs/operators';
import { Card, CardSuit, CardValue } from '../poker/poker-models';
import { GameStatus, Pot, SeatStatus, TableStatus } from './game-models';
import { GameWebSocketService } from './game-websocket.service';
import { ToasterService } from '../toaster/toaster.service';
import { LangUtils } from '../lib/lang.utils';
import {
  GameEvent,
  PotResult,
  SeatCard,
  HandPhase,
  ClientGameMessage,
  UserMessageEvent,
  SeatSummary,
} from './game-events';
import { PlayerAction } from './game-commands';
import { UserPictureService } from '../user/user-picture.service';
import { FACE_DOWN_CARD, describeCards, padToFullHand, withCardsShown } from './shown-cards';

/** The next deal is on hold while busted players decide whether to rebuy. */
export interface RebuyWait {
  /** When the wait ends and players still without chips lose their seats (ISO timestamp). */
  deadline: string;
  /** The players the table is still waiting on. */
  userIds: string[];
}

export interface TableState {
  tableId: string;
  tableStatus: TableStatus | null;
  handNumber: number;
  dealerPosition: number | null;
  smallBlindPosition: number | null;
  bigBlindPosition: number | null;
  smallBlindAmount: number;
  bigBlindAmount: number;
  communityCards: Card[];
  pots: Pot[];
  potTotal: number;
  phase: HandPhase | null;
  potResults: PotResult[] | null;
  /** Seat cards keyed by 1-indexed seat position. */
  seatCards: Map<number, SeatCard[]>;
  /** Per-seat summary keyed by 1-indexed seat position. */
  seatSummaries: Map<number, SeatSummary>;
  lastAction: { seatPosition: number; action: string } | null;
  /** 1-indexed seat position of the player on the clock, or null. */
  actionPosition: number | null;
  actionDeadline: string | null;
  callAmount: number;
  currentBet: number;
  minimumRaise: number;
  actionSeq: number;
  /** Set while the table waits for busted players to rebuy; null otherwise. */
  rebuy: RebuyWait | null;
}

export interface PlayerState {
  userId: string;
  displayName: string;
  chipCount: number;
  tableId: string | null;
  /** 1-indexed seat position (1..numberOfSeats), or null if not seated. */
  seatPosition: number | null;
  /** Everything this player has bought in for this game, in cents. */
  buyInTotal: number;
  /** Seated, but marked away after letting their action timer run out. */
  away?: boolean;
}

export interface GameState {
  gameId: string | null;
  status: GameStatus | null;
  /** The game's blinds in cents, from the game snapshot; 0 until it arrives. */
  smallBlind: number;
  bigBlind: number;
  players: Map<string, PlayerState>;
  tables: Map<string, TableState>;
  messages: Array<ClientGameMessage | UserMessageEvent>;
}

function createInitialState(): GameState {
  return {
    gameId: null,
    status: null,
    smallBlind: 0,
    bigBlind: 0,
    players: new Map(),
    tables: new Map(),
    messages: [],
  };
}

/**
 * A table we have not heard anything about yet. It starts with the game's blinds:
 * the only table event that carries them is `hand-started`, which a client that
 * joins or reconnects in the middle of a hand never receives for that hand.
 */
function createInitialTableState(tableId: string, game: Pick<GameState, 'smallBlind' | 'bigBlind'>): TableState {
  return {
    tableId,
    tableStatus: null,
    handNumber: 0,
    dealerPosition: null,
    smallBlindPosition: null,
    bigBlindPosition: null,
    smallBlindAmount: game.smallBlind,
    bigBlindAmount: game.bigBlind,
    communityCards: [],
    pots: [],
    potTotal: 0,
    phase: null,
    potResults: null,
    seatCards: new Map(),
    seatSummaries: new Map(),
    lastAction: null,
    actionPosition: null,
    actionDeadline: null,
    callAmount: 0,
    currentBet: 0,
    minimumRaise: 0,
    actionSeq: 0,
    rebuy: null,
  };
}

/** The wait without this player; null once nobody is left to wait for. */
function withoutRebuyer(rebuy: RebuyWait | null, userId: string): RebuyWait | null {
  if (!rebuy || !rebuy.userIds.includes(userId)) return rebuy;
  const userIds = rebuy.userIds.filter((id) => id !== userId);
  return userIds.length > 0 ? { ...rebuy, userIds } : null;
}

function summariesToMap(summaries: SeatSummary[]): Map<number, SeatSummary> {
  const map = new Map<number, SeatSummary>();
  for (const s of summaries) {
    map.set(s.seatPosition, s);
  }
  return map;
}

function sumPots(pots: Pot[]): number {
  return pots.reduce((sum, p) => sum + p.amount, 0);
}

@Injectable({
  providedIn: 'root',
})
export class GameStateService implements OnDestroy {
  private state$ = new BehaviorSubject<GameState>(createInitialState());
  private subscription: Subscription | null = null;

  private statusSubscription: Subscription | null = null;
  private toasterService = inject(ToasterService);
  private pictureService = inject(UserPictureService);
  private displayNames = new Map<string, string>();

  /** Every event, re-emitted after it has been applied to the state. */
  private readonly events$ = new Subject<GameEvent>();

  constructor(private webSocketService: GameWebSocketService) {}

  connectToGame(gameId: string): void {
    this.disconnect();

    const state = createInitialState();
    state.gameId = gameId;
    this.state$.next(state);

    // Subscribe to connection status BEFORE connecting so we don't miss the
    // 'connected' event (connectionStatus$ is a plain Subject).
    let joined = false;
    this.statusSubscription = this.webSocketService
      .getConnectionStatus()
      .pipe(
        filter((status) => status === 'connected')
      )
      .subscribe(() => {
        // Join only the first time. After a reconnect the player is still in the game, or was
        // removed from it, and an open browser tab should not put them back. The game state is
        // fetched every time, as it may have changed while the socket was down.
        if (!joined) {
          joined = true;
          this.webSocketService.sendCommand({
            commandId: 'join-game',
            gameId,
          });
        }
        this.webSocketService.sendCommand({
          commandId: 'get-game-state',
          gameId,
        });
      });

    this.subscription = this.webSocketService
      .connect(gameId)
      .subscribe((event) => {
        this.handleEvent(event);
        this.events$.next(event);
      });
  }

  /**
   * The raw event stream, for things that react to what happened rather than to
   * what the state now is (sound). Each event arrives after the state reflects it.
   */
  getEvents(): Observable<GameEvent> {
    return this.events$.asObservable();
  }

  disconnect(): void {
    this.subscription?.unsubscribe();
    this.subscription = null;
    this.statusSubscription?.unsubscribe();
    this.statusSubscription = null;
    this.webSocketService.disconnect();
    this.displayNames.clear();
    this.state$.next(createInitialState());
  }

  ngOnDestroy(): void {
    this.disconnect();
  }

  // --- Selectors ---

  getState(): Observable<GameState> {
    return this.state$.asObservable();
  }

  getGameStatus(): Observable<GameStatus | null> {
    return this.state$.pipe(
      map((s) => s.status),
      distinctUntilChanged()
    );
  }

  getPlayers(): Observable<Map<string, PlayerState>> {
    return this.state$.pipe(map((s) => s.players));
  }

  getTableState(tableId: string): Observable<TableState | undefined> {
    return this.state$.pipe(
      map((s) => s.tables.get(tableId)),
      distinctUntilChanged()
    );
  }

  getTables(): Observable<Map<string, TableState>> {
    return this.state$.pipe(map((s) => s.tables));
  }

  getMessages(): Observable<Array<ClientGameMessage | UserMessageEvent>> {
    return this.state$.pipe(map((s) => s.messages));
  }

  // --- Helpers ---

  private getDisplayName(userId: string): string {
    return this.displayNames.get(userId) ?? userId;
  }

  private createInfoMessage(gameId: string, message: string): ClientGameMessage {
    return {
      eventType: 'game-message',
      timestamp: new Date().toISOString(),
      gameId,
      message,
    };
  }

  private formatActionVerb(action: PlayerAction): string {
    switch (action.type) {
      case 'fold': return 'folds';
      case 'check': return 'checks';
      case 'call': return `calls ${LangUtils.formatCurrency(action.amount)}`;
      case 'bet': return `bets ${LangUtils.formatCurrency(action.amount)}`;
      case 'raise': return `raises to ${LangUtils.formatCurrency(action.amount)}`;
    }
  }

  private updateTable(
    state: GameState,
    tableId: string,
    updater: (table: TableState) => TableState
  ): void {
    const tables = new Map(state.tables);
    const existing = tables.get(tableId) ?? createInitialTableState(tableId, state);
    tables.set(tableId, updater(existing));
    state.tables = tables;
  }

  /**
   * Syncs player seat positions from a SeatSummary list. Seat positions are 1-indexed.
   */
  private syncPlayersFromSummaries(
    state: GameState,
    tableId: string,
    summaries: SeatSummary[]
  ): void {
    const players = new Map(state.players);
    for (const s of summaries) {
      if (!s.userId) continue;
      const existing = players.get(s.userId);
      if (existing) {
        players.set(s.userId, {
          ...existing,
          seatPosition: s.seatPosition,
          tableId,
          chipCount: s.chipCount,
        });
      } else {
        players.set(s.userId, {
          userId: s.userId,
          displayName: this.getDisplayName(s.userId),
          chipCount: s.chipCount,
          tableId,
          seatPosition: s.seatPosition,
          buyInTotal: 0,
        });
      }
    }
    state.players = players;
  }

  // --- Event Handling ---

  private handleEvent(event: GameEvent): void {
    const state = { ...this.state$.value };

    switch (event.eventType) {
      case 'game-status-changed':
        state.status = event.newStatus;
        state.messages = [...state.messages, this.createInfoMessage(event.gameId, `Game is now ${event.newStatus}`)];
        break;

      case 'player-joined': {
        const players = new Map(state.players);
        if (!players.has(event.userId)) {
          players.set(event.userId, {
            userId: event.userId,
            displayName: this.getDisplayName(event.userId),
            chipCount: 0,
            tableId: null,
            seatPosition: null,
            buyInTotal: 0,
          });
          // Someone new at the game: ask again who has which profile picture.
          this.webSocketService.sendCommand({ commandId: 'get-profile-pictures', gameId: event.gameId });
        }
        state.players = players;
        const name = this.getDisplayName(event.userId);
        state.messages = [...state.messages, this.createInfoMessage(event.gameId, `${name} joined the game`)];
        break;
      }

      case 'player-seated': {
        const players = new Map(state.players);
        const existing = players.get(event.userId);
        if (existing) {
          players.set(event.userId, { ...existing, tableId: event.tableId });
        }
        state.players = players;

        if (!state.tables.has(event.tableId)) {
          const tables = new Map(state.tables);
          tables.set(event.tableId, createInitialTableState(event.tableId, state));
          state.tables = tables;
        }
        break;
      }

      case 'player-unseated': {
        const players = new Map(state.players);
        const existing = players.get(event.userId);
        if (existing) {
          players.set(event.userId, { ...existing, tableId: null, seatPosition: null });
        }
        state.players = players;

        this.updateTable(state, event.tableId, (t) => {
          const seatSummaries = new Map(t.seatSummaries);
          seatSummaries.delete(event.seatPosition);
          return { ...t, seatSummaries, rebuy: withoutRebuyer(t.rebuy, event.userId) };
        });
        const name = this.getDisplayName(event.userId);
        state.messages = [...state.messages, this.createInfoMessage(event.gameId, `${name} gave up their seat`)];
        break;
      }

      case 'game-message':
        state.messages = [...state.messages, event];
        break;

      case 'chat-message': {
        const chatMsg: ClientGameMessage = {
          eventType: 'game-message',
          timestamp: event.timestamp,
          gameId: event.gameId,
          message: event.message,
          kind: 'chat',
          senderId: event.userId,
          senderName: this.getDisplayName(event.userId),
        };
        state.messages = [...state.messages, chatMsg];
        break;
      }

      case 'user-message':
        state.messages = [...state.messages, event];
        if (event.severity === 'ERROR' || event.severity === 'WARNING') {
          this.toasterService.displayToast({
            message: event.message,
            type: event.severity === 'ERROR' ? 'error' : 'warning',
          });
        }
        break;

      case 'player-buy-in': {
        const players = new Map(state.players);
        const existing = players.get(event.userId);
        players.set(event.userId, {
          userId: event.userId,
          displayName: existing?.displayName ?? this.getDisplayName(event.userId),
          chipCount: event.newChipCount,
          tableId: existing?.tableId ?? null,
          seatPosition: existing?.seatPosition ?? null,
          buyInTotal: (existing?.buyInTotal ?? 0) + event.amount,
        });
        state.players = players;
        // A table waiting on this player to rebuy has one fewer to wait for.
        const rebuyTable = existing?.tableId ? state.tables.get(existing.tableId) : undefined;
        if (rebuyTable?.rebuy?.userIds.includes(event.userId)) {
          this.updateTable(state, rebuyTable.tableId, (t) => ({ ...t, rebuy: withoutRebuyer(t.rebuy, event.userId) }));
        }
        const name = this.getDisplayName(event.userId);
        state.messages = [...state.messages, this.createInfoMessage(event.gameId, `${name} bought in for ${LangUtils.formatCurrency(event.amount)}`)];
        break;
      }

      case 'player-moved-tables': {
        const players = new Map(state.players);
        const existing = players.get(event.userId);
        players.set(event.userId, {
          userId: event.userId,
          displayName: existing?.displayName ?? this.getDisplayName(event.userId),
          chipCount: existing?.chipCount ?? 0,
          tableId: event.toTableId,
          seatPosition: existing?.seatPosition ?? null,
          buyInTotal: existing?.buyInTotal ?? 0,
        });
        state.players = players;

        if (!state.tables.has(event.toTableId)) {
          const tables = new Map(state.tables);
          tables.set(event.toTableId, createInitialTableState(event.toTableId, state));
          state.tables = tables;
        }
        const name = this.getDisplayName(event.userId);
        state.messages = [...state.messages, this.createInfoMessage(event.gameId, `${name} was assigned to a table`)];
        break;
      }

      case 'player-left': {
        const players = new Map(state.players);
        const existing = players.get(event.userId);
        if (existing) {
          players.set(event.userId, { ...existing, tableId: null, seatPosition: null, away: false });
        }
        state.players = players;

        if (event.tableId != null && event.seatPosition != null) {
          const seatPosition = event.seatPosition;
          this.updateTable(state, event.tableId, (t) => {
            const seatSummaries = new Map(t.seatSummaries);
            seatSummaries.delete(seatPosition);
            const seatCards = new Map(t.seatCards);
            seatCards.delete(seatPosition);
            return { ...t, seatSummaries, seatCards, rebuy: withoutRebuyer(t.rebuy, event.userId) };
          });
        }
        // The server's game message says who left; no second line here.
        break;
      }

      case 'player-away-changed': {
        const players = new Map(state.players);
        const existing = players.get(event.userId);
        if (existing) {
          players.set(event.userId, { ...existing, away: event.away });
        }
        state.players = players;
        const name = this.getDisplayName(event.userId);
        state.messages = [
          ...state.messages,
          this.createInfoMessage(event.gameId, event.away ? `${name} is away` : `${name} is back`),
        ];
        break;
      }

      case 'player-disconnected': {
        const name = this.getDisplayName(event.userId);
        state.messages = [...state.messages, this.createInfoMessage(event.gameId, `${name} disconnected`)];
        break;
      }

      case 'player-reconnected': {
        const name = this.getDisplayName(event.userId);
        state.messages = [...state.messages, this.createInfoMessage(event.gameId, `${name} reconnected`)];
        break;
      }

      case 'admin-viewing-replay': {
        state.messages = [
          ...state.messages,
          this.createInfoMessage(event.gameId, `${event.adminAlias} is reviewing hand #${event.handNumber}`),
        ];
        break;
      }

      case 'table-status-changed': {
        this.updateTable(state, event.tableId, (t) => ({
          ...t,
          tableStatus: event.newStatus,
        }));
        break;
      }

      case 'hand-phase-changed': {
        this.updateTable(state, event.tableId, (t) => ({
          ...t,
          phase: event.newPhase,
          // The wait for rebuys lasts exactly as long as PREDEAL does.
          rebuy: event.newPhase === 'PREDEAL' ? t.rebuy : null,
        }));
        break;
      }

      case 'waiting-for-players': {
        this.updateTable(state, event.tableId, (t) => ({
          ...t,
          phase: 'WAITING_FOR_PLAYERS',
          rebuy: null,
        }));
        break;
      }

      case 'waiting-for-rebuys': {
        this.updateTable(state, event.tableId, (t) => ({
          ...t,
          phase: 'PREDEAL',
          rebuy: { deadline: event.deadline, userIds: event.userIds },
        }));
        break;
      }

      case 'blind-posted': {
        this.updateTable(state, event.tableId, (t) => {
          const seatSummaries = new Map(t.seatSummaries);
          const prior = seatSummaries.get(event.seatPosition);
          if (prior) {
            seatSummaries.set(event.seatPosition, {
              ...prior,
              chipCount: prior.chipCount - event.amountPosted,
              currentBetAmount: prior.currentBetAmount + event.amountPosted,
            });
          }
          return { ...t, seatSummaries };
        });
        const players = new Map(state.players);
        const existingPlayer = players.get(event.userId);
        if (existingPlayer) {
          players.set(event.userId, {
            ...existingPlayer,
            chipCount: existingPlayer.chipCount - event.amountPosted,
          });
          state.players = players;
        }
        break;
      }

      case 'hand-started': {
        this.updateTable(state, event.tableId, (t) => ({
          ...t,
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
          // Cards are going out. (Not PREDEAL: that phase means the deal is on hold.)
          phase: 'DEAL',
          rebuy: null,
          potResults: null,
          seatCards: new Map(),
          seatSummaries: summariesToMap(event.seats),
          lastAction: null,
          actionPosition: null,
          actionDeadline: null,
          callAmount: 0,
          actionSeq: 0,
        }));
        this.syncPlayersFromSummaries(state, event.tableId, event.seats);
        state.messages = [...state.messages, this.createInfoMessage(event.gameId, `Hand #${event.handNumber} started`)];
        break;
      }

      case 'hole-cards-dealt': {
        this.updateTable(state, event.tableId, (t) => {
          const seatCards = new Map(t.seatCards);
          // Set the current player's actual cards
          seatCards.set(event.seatPosition, event.cards);
          // Set face-down placeholders for all other dealt seats
          const faceDownCards: SeatCard[] = [FACE_DOWN_CARD, FACE_DOWN_CARD];
          for (const pos of event.seatsWithCards ?? []) {
            if (!seatCards.has(pos)) {
              seatCards.set(pos, faceDownCards);
            }
          }
          return { ...t, seatCards };
        });
        break;
      }

      case 'community-cards-dealt': {
        this.updateTable(state, event.tableId, (t) => ({
          ...t,
          communityCards: event.allCommunityCards,
          // An all-in run-out deals its streets inside the showdown; stay in it.
          phase: t.phase === 'SHOWDOWN' ? t.phase : event.phase,
        }));
        break;
      }

      case 'player-acted': {
        this.updateTable(state, event.tableId, (t) => {
          const seatSummaries = new Map(t.seatSummaries);
          const prior = seatSummaries.get(event.seatPosition);
          if (prior) {
            // PlayerActed doesn't carry currentBetAmount; derive it from the
            // chip delta. Fold/check spend 0 chips so bet is unchanged; call/
            // bet/raise/all-in increase the seat's bet by exactly the chips
            // that left the stack.
            const chipsSpent = prior.chipCount - event.chipCount;
            seatSummaries.set(event.seatPosition, {
              ...prior,
              status: event.resultingStatus,
              chipCount: event.chipCount,
              currentBetAmount: prior.currentBetAmount + chipsSpent,
            });
          }
          return {
            ...t,
            lastAction: {
              seatPosition: event.seatPosition,
              action: event.action.type,
            },
            currentBet: event.currentBet,
            minimumRaise: event.minimumRaise,
            potTotal: event.potTotal,
            seatSummaries,
            actionSeq: t.actionSeq + 1,
          };
        });

        // Append action history message
        const actorName = this.getDisplayName(event.userId);
        const verb = this.formatActionVerb(event.action);
        const allInSuffix = event.resultingStatus === 'ALL_IN' ? ' (all in)' : '';
        const actionMsg: ClientGameMessage = {
          eventType: 'game-message',
          timestamp: new Date().toISOString(),
          gameId: event.gameId,
          message: `${actorName} ${verb}${allInSuffix}`,
          kind: 'action',
        };
        state.messages = [...state.messages, actionMsg];

        // Update player chip count
        const players = new Map(state.players);
        const existing = players.get(event.userId);
        if (existing) {
          players.set(event.userId, { ...existing, chipCount: event.chipCount });
          state.players = players;
        }
        break;
      }

      case 'player-timed-out': {
        this.updateTable(state, event.tableId, (t) => ({
          ...t,
          lastAction: {
            seatPosition: event.seatPosition,
            action: event.defaultAction.type,
          },
          actionSeq: t.actionSeq + 1,
        }));
        break;
      }

      case 'action-on-player': {
        this.updateTable(state, event.tableId, (t) => ({
          ...t,
          actionPosition: event.seatPosition,
          actionDeadline: event.actionDeadline,
          currentBet: event.currentBet,
          minimumRaise: event.minimumRaise,
          callAmount: event.callAmount,
          potTotal: event.potTotal,
        }));
        break;
      }

      case 'betting-round-complete': {
        this.updateTable(state, event.tableId, (t) => ({
          ...t,
          pots: event.pots,
          potTotal: event.potTotal,
          seatSummaries: summariesToMap(event.seats),
          // completedPhase is the phase that just finished; HandPhaseChanged
          // drives the next phase. Clear per-round transient action state.
          actionPosition: null,
          actionDeadline: null,
          callAmount: 0,
          lastAction: null,
        }));
        this.syncPlayersFromSummaries(state, event.tableId, event.seats);
        break;
      }

      case 'showdown-result': {
        this.updateTable(state, event.tableId, (t) => ({
          ...t,
          potResults: event.potResults,
        }));
        // Credit the winnings now rather than waiting for the next hand's seat
        // summaries: the stack should go up as the pot is pushed, and a winner who
        // was all in must not look busted in between. hand-started stays authoritative.
        const players = new Map(state.players);
        for (const pot of event.potResults) {
          for (const winner of pot.winners) {
            const existing = players.get(winner.userId);
            if (existing) {
              players.set(winner.userId, { ...existing, chipCount: existing.chipCount + winner.amount });
            }
          }
        }
        state.players = players;
        for (const pot of event.potResults) {
          for (const winner of pot.winners) {
            const name = this.getDisplayName(winner.userId);
            const desc = winner.handDescription
              ? ` (${winner.handDescription})`
              : '';
            const msg: ClientGameMessage = {
              eventType: 'game-message',
              timestamp: new Date().toISOString(),
              gameId: event.gameId,
              message: `${name} won ${LangUtils.formatCurrency(winner.amount)}${desc}`,
              kind: 'showdown',
            };
            state.messages = [...state.messages, msg];
          }
        }
        break;
      }

      case 'cards-shown': {
        this.updateTable(state, event.tableId, (t) => {
          const seatCards = new Map(t.seatCards);
          seatCards.set(event.seatPosition, withCardsShown(seatCards.get(event.seatPosition), event.cards));
          return { ...t, seatCards };
        });
        const shownText = describeCards(event.cards.map((c) => c.card));
        const hand = event.handDescription ? ` (${event.handDescription})` : '';
        state.messages = [
          ...state.messages,
          this.createInfoMessage(event.gameId, `${this.getDisplayName(event.userId)} shows ${shownText}${hand}`),
        ];
        break;
      }

      case 'hand-complete': {
        this.updateTable(state, event.tableId, (t) => ({
          ...t,
          phase: 'HAND_COMPLETE',
          actionPosition: null,
          actionDeadline: null,
          callAmount: 0,
          lastAction: null,
        }));
        break;
      }

      case 'game-snapshot': {
        state.status = event.status;
        state.smallBlind = event.smallBlind;
        state.bigBlind = event.bigBlind;

        const players = new Map<string, PlayerState>();
        for (const player of event.players) {
          const displayName = player.user.alias || player.user.name || player.user.id;
          this.displayNames.set(player.user.id, displayName);
          players.set(player.user.id, {
            userId: player.user.id,
            displayName,
            chipCount: player.chipCount,
            tableId: player.tableId,
            seatPosition: null,
            buyInTotal: player.buyInTotal ?? 0,
            away: player.status === 'AWAY' && player.tableId != null,
          });
        }
        state.players = players;

        // Ensure table entries exist for all table IDs and request each table's state
        const tables = new Map(state.tables);
        for (const tableId of event.tableIds) {
          const existing = tables.get(tableId);
          if (!existing) {
            tables.set(tableId, createInitialTableState(tableId, state));
          } else if (!existing.bigBlindAmount) {
            // A table created before the snapshot arrived has no blinds yet.
            tables.set(tableId, {
              ...existing,
              smallBlindAmount: event.smallBlind,
              bigBlindAmount: event.bigBlind,
            });
          }
          this.webSocketService.sendCommand({
            commandId: 'get-table-state',
            gameId: event.gameId,
            tableId,
          });
        }
        state.tables = tables;

        // Joining or rejoining a game: ask afresh who has which profile picture.
        this.webSocketService.sendCommand({ commandId: 'get-profile-pictures', gameId: event.gameId });
        break;
      }

      case 'profile-pictures':
        // The answer covers this game's players; a player missing from it has no picture.
        this.pictureService.updatePictureFileIds(event.pictureFileIds, state.players.keys());
        break;

      case 'table-snapshot': {
        const t = event.table;
        // seats[i] in the snapshot corresponds to seat position (i + 1).
        const seatCards = new Map<number, SeatCard[]>();
        for (let i = 0; i < t.seats.length; i++) {
          const pos = i + 1;
          if (t.seats[i].cards) {
            // Another seat lists only its face-up cards; our own seat is always complete.
            seatCards.set(pos, padToFullHand(t.seats[i].cards!));
          }
        }

        // Build SeatSummary map from the Table's seats.
        const seatSummaries = new Map<number, SeatSummary>();
        for (let i = 0; i < t.seats.length; i++) {
          const pos = i + 1;
          const seat = t.seats[i];
          if (seat.status === ('EMPTY' as SeatStatus) || !seat.player) {
            continue;
          }
          seatSummaries.set(pos, {
            seatPosition: pos,
            userId: seat.player.user.id,
            status: seat.isAllIn ? 'ALL_IN' : seat.status === 'FOLDED' ? 'FOLDED' : 'ACTIVE',
            chipCount: seat.player.chipCount,
            currentBetAmount: seat.currentBetAmount,
          });
        }

        // What the seat on the clock owes. Normally this arrives with action-on-player, but a
        // client that joins or reconnects mid-turn only gets the snapshot, so work it out the
        // same way the server does: the table's bet less what that seat already has in.
        // A client that joins or reconnects while the table waits for rebuys gets no
        // waiting-for-rebuys event; the snapshot says who is broke and until when.
        const rebuyUserIds = t.seats
          .filter((s) => s.player?.status === 'BUYING_IN' && s.player.chipCount <= 0)
          .map((s) => s.player!.user.id);
        const rebuy = t.handPhase === 'PREDEAL' && t.rebuyDeadline && rebuyUserIds.length > 0
          ? { deadline: t.rebuyDeadline, userIds: rebuyUserIds }
          : null;

        const actionSeat = t.actionPosition != null ? t.seats[t.actionPosition - 1] : undefined;
        const callAmount = actionSeat ? Math.max(0, t.currentBet - actionSeat.currentBetAmount) : 0;

        this.updateTable(state, t.id, (existing) => ({
          ...existing,
          tableStatus: t.status,
          handNumber: t.handNumber,
          dealerPosition: t.dealerPosition,
          smallBlindPosition: t.smallBlindPosition,
          bigBlindPosition: t.bigBlindPosition,
          communityCards: t.communityCards,
          pots: t.pots,
          potTotal: sumPots(t.pots),
          phase: t.handPhase,
          potResults: null,
          seatCards,
          seatSummaries,
          lastAction: null,
          actionPosition: t.actionPosition,
          actionDeadline: t.actionDeadline,
          currentBet: t.currentBet,
          minimumRaise: t.minimumRaise,
          callAmount,
          rebuy,
        }));

        // Update player seat positions and display names from the table snapshot
        const players = new Map(state.players);
        for (let i = 0; i < t.seats.length; i++) {
          const pos = i + 1;
          const seat = t.seats[i];
          if (seat.player) {
            const userId = seat.player.user.id;
            const displayName = seat.player.user.alias || seat.player.user.name || userId;
            this.displayNames.set(userId, displayName);
            const existing = players.get(userId);
            if (existing) {
              players.set(userId, { ...existing, seatPosition: pos, tableId: t.id });
            }
          }
        }
        state.players = players;
        break;
      }
    }

    this.state$.next(state);
  }
}
