import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';

import { GameStateService } from './game-state.service';
import { GameWebSocketService, ConnectionStatus } from './game-websocket.service';
import { ToasterService } from '../toaster/toaster.service';
import { UserPictureService } from '../user/user-picture.service';
import { CardSuit, CardValue } from '../poker/poker-models';
import { Table } from './game-models';
import {
  AdminViewingReplayEvent,
  BlindPostedEvent,
  CardsShownEvent,
  ChatMessageEvent,
  ClientGameMessage,
  GameEvent,
  HandStartedEvent,
  PlayerActedEvent,
  PlayerDisconnectedEvent,
  PlayerReconnectedEvent,
  SeatSummary,
  ShowdownResultEvent,
  TableSnapshotEvent,
  UserMessageEvent,
} from './game-events';

class FakeWebSocketService {
  events$ = new Subject<GameEvent>();
  status$ = new Subject<ConnectionStatus>();
  sentCommands: unknown[] = [];

  connect() {
    return this.events$.asObservable();
  }
  disconnect() {}
  sendCommand(c: unknown) {
    this.sentCommands.push(c);
  }
  getConnectionStatus() {
    return this.status$.asObservable();
  }
}

const TABLE_ID = 'table-1';
const GAME_ID = 'game-1';

function seat(
  seatPosition: number,
  userId: string,
  chipCount: number,
  currentBetAmount = 0,
  status: SeatSummary['status'] = 'ACTIVE'
): SeatSummary {
  return { seatPosition, userId, status, chipCount, currentBetAmount };
}

function handStarted(seats: SeatSummary[]): HandStartedEvent {
  return {
    eventType: 'hand-started',
    timestamp: '2026-05-09T00:00:00Z',
    gameId: GAME_ID,
    tableId: TABLE_ID,
    handNumber: 1,
    dealerPosition: 1,
    smallBlindPosition: 2,
    bigBlindPosition: 3,
    smallBlindAmount: 5,
    bigBlindAmount: 10,
    currentBet: 10,
    minimumRaise: 10,
    seats,
  };
}

describe('GameStateService', () => {
  let service: GameStateService;
  let ws: FakeWebSocketService;
  let pictures: { updatePictureFileIds: jest.Mock };

  beforeEach(() => {
    ws = new FakeWebSocketService();
    pictures = { updatePictureFileIds: jest.fn() };
    TestBed.configureTestingModule({
      providers: [
        GameStateService,
        { provide: GameWebSocketService, useValue: ws },
        { provide: ToasterService, useValue: { displayToast: jest.fn() } },
        { provide: UserPictureService, useValue: pictures },
      ],
    });
    service = TestBed.inject(GameStateService);
    service.connectToGame(GAME_ID);
  });

  function getSeat(pos: number): SeatSummary | undefined {
    let result: SeatSummary | undefined;
    service.getTableState(TABLE_ID).subscribe((t) => {
      result = t?.seatSummaries.get(pos);
    });
    return result;
  }

  describe('connecting', () => {
    const ids = () => ws.sentCommands.map((c) => (c as { commandId: string }).commandId);

    it('joins once, but fetches the game state again after every reconnect', () => {
      ws.status$.next('connected');
      expect(ids()).toEqual(['join-game', 'get-game-state']);

      ws.status$.next('disconnected');
      ws.status$.next('connecting');
      ws.status$.next('connected');
      expect(ids()).toEqual(['join-game', 'get-game-state', 'get-game-state']);
    });
  });

  describe('player-acted', () => {
    it('updates the seat currentBetAmount based on the chip-count delta', () => {
      ws.events$.next(
        handStarted([seat(2, 'user-2', 95, 5), seat(3, 'user-3', 90, 10)])
      );

      const acted: PlayerActedEvent = {
        eventType: 'player-acted',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 3,
        userId: 'user-3',
        action: { type: 'raise', amount: 30 },
        chipCount: 70,
        resultingStatus: 'ACTIVE',
        currentBet: 30,
        minimumRaise: 20,
        potTotal: 35,
      };
      ws.events$.next(acted);

      const s = getSeat(3)!;
      expect(s.chipCount).toBe(70);
      expect(s.currentBetAmount).toBe(30);
      expect(s.status).toBe('ACTIVE');
    });

    it('leaves currentBetAmount unchanged on fold (zero chips spent)', () => {
      ws.events$.next(
        handStarted([seat(2, 'user-2', 95, 5), seat(3, 'user-3', 90, 10)])
      );

      const folded: PlayerActedEvent = {
        eventType: 'player-acted',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 2,
        userId: 'user-2',
        action: { type: 'fold' },
        chipCount: 95,
        resultingStatus: 'FOLDED',
        currentBet: 10,
        minimumRaise: 10,
        potTotal: 15,
      };
      ws.events$.next(folded);

      const s = getSeat(2)!;
      expect(s.chipCount).toBe(95);
      expect(s.currentBetAmount).toBe(5);
      expect(s.status).toBe('FOLDED');
    });

    it('accumulates currentBetAmount across multiple actions in the same round', () => {
      ws.events$.next(
        handStarted([seat(2, 'user-2', 95, 5), seat(3, 'user-3', 90, 10)])
      );

      ws.events$.next({
        eventType: 'player-acted',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 3,
        userId: 'user-3',
        action: { type: 'raise', amount: 30 },
        chipCount: 70,
        resultingStatus: 'ACTIVE',
        currentBet: 30,
        minimumRaise: 20,
        potTotal: 35,
      } satisfies PlayerActedEvent);

      // SB calls: was 5 in, owes 25 more to match the 30-bet
      ws.events$.next({
        eventType: 'player-acted',
        timestamp: '2026-05-09T00:00:02Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 2,
        userId: 'user-2',
        action: { type: 'call', amount: 25 },
        chipCount: 70,
        resultingStatus: 'ACTIVE',
        currentBet: 30,
        minimumRaise: 20,
        potTotal: 60,
      } satisfies PlayerActedEvent);

      expect(getSeat(2)!.currentBetAmount).toBe(30);
      expect(getSeat(3)!.currentBetAmount).toBe(30);
    });
  });

  describe('actionSeq', () => {
    function getActionSeq(): number | undefined {
      let seq: number | undefined;
      service.getTableState(TABLE_ID).subscribe((t) => {
        seq = t?.actionSeq;
      });
      return seq;
    }

    it('initializes to 0 when a hand starts', () => {
      ws.events$.next(handStarted([seat(2, 'user-2', 100, 0), seat(3, 'user-3', 100, 0)]));
      expect(getActionSeq()).toBe(0);
    });

    it('increments on each player-acted event', () => {
      ws.events$.next(handStarted([seat(2, 'user-2', 95, 5), seat(3, 'user-3', 90, 10)]));

      ws.events$.next({
        eventType: 'player-acted',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 3,
        userId: 'user-3',
        action: { type: 'raise', amount: 30 },
        chipCount: 70,
        resultingStatus: 'ACTIVE',
        currentBet: 30,
        minimumRaise: 20,
        potTotal: 35,
      } satisfies PlayerActedEvent);
      expect(getActionSeq()).toBe(1);

      ws.events$.next({
        eventType: 'player-acted',
        timestamp: '2026-05-09T00:00:02Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 2,
        userId: 'user-2',
        action: { type: 'call', amount: 25 },
        chipCount: 70,
        resultingStatus: 'ACTIVE',
        currentBet: 30,
        minimumRaise: 20,
        potTotal: 60,
      } satisfies PlayerActedEvent);
      expect(getActionSeq()).toBe(2);
    });

    it('resets to 0 when a new hand starts', () => {
      ws.events$.next(handStarted([seat(2, 'user-2', 95, 5), seat(3, 'user-3', 90, 10)]));

      ws.events$.next({
        eventType: 'player-acted',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 3,
        userId: 'user-3',
        action: { type: 'fold' },
        chipCount: 90,
        resultingStatus: 'FOLDED',
        currentBet: 10,
        minimumRaise: 10,
        potTotal: 15,
      } satisfies PlayerActedEvent);
      expect(getActionSeq()).toBe(1);

      ws.events$.next(handStarted([seat(2, 'user-2', 95, 5), seat(3, 'user-3', 90, 10)]));
      expect(getActionSeq()).toBe(0);
    });

    it('bumps on player-timed-out and records the default action', () => {
      ws.events$.next(handStarted([seat(2, 'user-2', 95, 5), seat(3, 'user-3', 90, 10)]));

      ws.events$.next({
        eventType: 'player-timed-out',
        timestamp: '2026-05-09T00:00:03Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 3,
        userId: 'user-3',
        defaultAction: { type: 'fold' },
      });

      expect(getActionSeq()).toBe(1);

      let lastAction: { seatPosition: number; action: string } | null = null;
      service.getTableState(TABLE_ID).subscribe((t) => {
        lastAction = t?.lastAction ?? null;
      });
      expect(lastAction).toEqual({ seatPosition: 3, action: 'fold' });
    });
  });

  describe('blind-posted', () => {
    it('debits chips and credits currentBetAmount on the posting seat', () => {
      // Seed seat summaries via a minimal hand-started so the seat exists.
      ws.events$.next(handStarted([seat(2, 'user-2', 100, 0), seat(3, 'user-3', 100, 0)]));

      const sb: BlindPostedEvent = {
        eventType: 'blind-posted',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 2,
        userId: 'user-2',
        blindType: 'SMALL',
        amountPosted: 5,
      };
      ws.events$.next(sb);

      const s = getSeat(2)!;
      expect(s.chipCount).toBe(95);
      expect(s.currentBetAmount).toBe(5);
    });
  });

  describe('chat-message', () => {
    it('appends a chat message with the sender and the server timestamp', () => {
      ws.events$.next({
        eventType: 'chat-message',
        timestamp: '2026-12-12T00:00:01Z',
        gameId: GAME_ID,
        userId: 'user-2',
        message: 'nice hand',
      } satisfies ChatMessageEvent);

      let messages: Array<ClientGameMessage | UserMessageEvent> = [];
      service.getMessages().subscribe((m) => { messages = m; });
      const last = messages.at(-1) as ClientGameMessage;
      expect(last.kind).toBe('chat');
      expect(last.senderId).toBe('user-2');
      expect(last.senderName).toBe('user-2');
      expect(last.message).toBe('nice hand');
      expect(last.timestamp).toBe('2026-12-12T00:00:01Z');
    });
  });

  describe('presence and replay events', () => {
    it('appends an info message on player-disconnected', () => {
      const evt: PlayerDisconnectedEvent = {
        eventType: 'player-disconnected',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        userId: 'user-2',
      };
      ws.events$.next(evt);

      let messages: ReadonlyArray<{ message: string }> = [];
      service.getMessages().subscribe((m) => (messages = m));
      expect(messages.at(-1)?.message).toContain('disconnected');
    });

    it('appends an info message on player-reconnected', () => {
      const evt: PlayerReconnectedEvent = {
        eventType: 'player-reconnected',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        userId: 'user-2',
      };
      ws.events$.next(evt);

      let messages: ReadonlyArray<{ message: string }> = [];
      service.getMessages().subscribe((m) => (messages = m));
      expect(messages.at(-1)?.message).toContain('reconnected');
    });

    it('appends an info message naming the admin on admin-viewing-replay', () => {
      const evt: AdminViewingReplayEvent = {
        eventType: 'admin-viewing-replay',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        adminUserId: 'admin-1',
        adminAlias: 'TheBoss',
        tableId: TABLE_ID,
        handNumber: 42,
      };
      ws.events$.next(evt);

      let messages: ReadonlyArray<{ message: string }> = [];
      service.getMessages().subscribe((m) => (messages = m));
      expect(messages.at(-1)?.message).toContain('TheBoss');
      expect(messages.at(-1)?.message).toContain('42');
    });
  });

  describe('showdown-result messages', () => {
    it('tags emitted winner messages with kind="showdown"', () => {
      ws.events$.next(handStarted([seat(2, 'user-2', 95, 5), seat(3, 'user-3', 90, 10)]));

      ws.events$.next({
        eventType: 'showdown-result',
        timestamp: '2026-05-09T00:01:00Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        potResults: [
          {
            potIndex: 0,
            potAmount: 50,
            winners: [
              {
                seatPosition: 3,
                userId: 'user-3',
                amount: 50,
                handDescription: 'Pair of Aces',
                winningCards: [
                  { value: CardValue.ACE, suit: CardSuit.SPADE },
                  { value: CardValue.ACE, suit: CardSuit.HEART },
                ],
              },
            ],
          },
        ],
      } satisfies ShowdownResultEvent);

      let messages: Array<ClientGameMessage | UserMessageEvent> = [];
      service.getMessages().subscribe((m) => { messages = m; });
      const winnerMsg = messages.find(
        (m) => m.eventType === 'game-message' && (m as ClientGameMessage).kind === 'showdown'
      );
      expect(winnerMsg).toBeDefined();
      expect(winnerMsg!.message).toContain('Pair of Aces');
    });
  });

  describe('cards-shown', () => {
    function cardsShown(seatPosition: number, userId: string, cards: CardsShownEvent['cards'],
                        handDescription: string | null = null): CardsShownEvent {
      return {
        eventType: 'cards-shown',
        timestamp: '2026-05-09T00:01:00Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition,
        userId,
        cards,
        handDescription,
      };
    }

    function seatCards(position: number) {
      let cards: unknown;
      service.getTableState(TABLE_ID).subscribe((t) => (cards = t?.seatCards.get(position)));
      return cards;
    }

    const ACE = { value: CardValue.ACE, suit: CardSuit.SPADE };
    const KING = { value: CardValue.KING, suit: CardSuit.DIAMOND };

    beforeEach(() => {
      ws.events$.next(handStarted([seat(2, 'user-2', 95, 5), seat(3, 'user-3', 90, 10)]));
      // We are seat 2; seat 3 was dealt in too.
      ws.events$.next({
        eventType: 'hole-cards-dealt',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        userId: 'user-2',
        seatPosition: 2,
        cards: [{ card: ACE, showCard: false }, { card: KING, showCard: false }],
        seatsWithCards: [2, 3],
      });
    });

    it('turns another seat\'s hand face up', () => {
      ws.events$.next(cardsShown(3, 'user-3', [{ cardIndex: 0, card: ACE }, { cardIndex: 1, card: KING }], 'PAIR'));

      expect(seatCards(3)).toEqual([{ card: ACE, showCard: true }, { card: KING, showCard: true }]);
    });

    it('turns over one card and leaves the other face down', () => {
      ws.events$.next(cardsShown(3, 'user-3', [{ cardIndex: 1, card: KING }]));

      const cards = seatCards(3) as Array<{ showCard: boolean }>;
      expect(cards[0].showCard).toBe(false);
      expect(cards[1]).toEqual({ card: KING, showCard: true });
    });

    it('marks our own card as shown to the table', () => {
      ws.events$.next(cardsShown(2, 'user-2', [{ cardIndex: 0, card: ACE }]));

      expect(seatCards(2)).toEqual([{ card: ACE, showCard: true }, { card: KING, showCard: false }]);
    });

    it('stays in the showdown while an all-in board is run out', () => {
      ws.events$.next({
        eventType: 'hand-phase-changed',
        timestamp: '2026-05-09T00:01:00Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        oldPhase: 'PRE_FLOP_BETTING',
        newPhase: 'SHOWDOWN',
      } as GameEvent);
      ws.events$.next({
        eventType: 'community-cards-dealt',
        timestamp: '2026-05-09T00:01:02Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        cards: [ACE],
        phase: 'TURN',
        allCommunityCards: [KING, KING, KING, ACE],
      } as GameEvent);

      let phase: unknown;
      let board = 0;
      service.getTableState(TABLE_ID).subscribe((t) => { phase = t?.phase; board = t?.communityCards.length ?? 0; });
      expect(phase).toBe('SHOWDOWN');
      expect(board).toBe(4);
    });

    it('logs what was shown', () => {
      ws.events$.next(cardsShown(3, 'user-3', [{ cardIndex: 0, card: ACE }], 'PAIR'));

      let messages: Array<ClientGameMessage | UserMessageEvent> = [];
      service.getMessages().subscribe((m) => { messages = m; });
      expect(messages.at(-1)?.message).toContain('shows A\u2660 (PAIR)');
    });
  });

  describe('player-acted log messages', () => {
    function getMessages(): Array<ClientGameMessage | UserMessageEvent> {
      let result: Array<ClientGameMessage | UserMessageEvent> = [];
      service.getMessages().subscribe((m) => { result = m; });
      return result;
    }

    beforeEach(() => {
      ws.events$.next(handStarted([seat(2, 'user-2', 95, 5), seat(3, 'user-3', 90, 10)]));
    });

    it('logs "folds" with kind=action', () => {
      ws.events$.next({
        eventType: 'player-acted',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 2,
        userId: 'user-2',
        action: { type: 'fold' },
        chipCount: 95,
        resultingStatus: 'FOLDED',
        currentBet: 10,
        minimumRaise: 10,
        potTotal: 15,
      } satisfies PlayerActedEvent);

      const last = getMessages().at(-1)!;
      expect(last.eventType).toBe('game-message');
      expect((last as ClientGameMessage).kind).toBe('action');
      expect(last.message).toMatch(/folds$/);
    });

    it('logs "calls $X.XX"', () => {
      ws.events$.next({
        eventType: 'player-acted',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 2,
        userId: 'user-2',
        action: { type: 'call', amount: 5 },
        chipCount: 90,
        resultingStatus: 'ACTIVE',
        currentBet: 10,
        minimumRaise: 10,
        potTotal: 20,
      } satisfies PlayerActedEvent);

      expect(getMessages().at(-1)!.message).toMatch(/calls \$0\.05$/);
    });

    it('logs "raises to $X.XX" using the wire-level total bet amount', () => {
      ws.events$.next({
        eventType: 'player-acted',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 3,
        userId: 'user-3',
        action: { type: 'raise', amount: 30 },
        chipCount: 70,
        resultingStatus: 'ACTIVE',
        currentBet: 30,
        minimumRaise: 20,
        potTotal: 35,
      } satisfies PlayerActedEvent);

      expect(getMessages().at(-1)!.message).toMatch(/raises to \$0\.30$/);
    });

    it('appends "(all in)" when resultingStatus is ALL_IN', () => {
      ws.events$.next({
        eventType: 'player-acted',
        timestamp: '2026-05-09T00:00:01Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        seatPosition: 3,
        userId: 'user-3',
        action: { type: 'raise', amount: 90 },
        chipCount: 0,
        resultingStatus: 'ALL_IN',
        currentBet: 90,
        minimumRaise: 80,
        potTotal: 95,
      } satisfies PlayerActedEvent);

      expect(getMessages().at(-1)!.message).toMatch(/raises to \$0\.90 \(all in\)$/);
    });
  });

  describe('blinds after joining or reconnecting mid-hand', () => {
    function blinds(): { small: number; big: number } | undefined {
      let result: { small: number; big: number } | undefined;
      service.getTableState(TABLE_ID).subscribe((t) => {
        result = t ? { small: t.smallBlindAmount, big: t.bigBlindAmount } : undefined;
      });
      return result;
    }

    function gameSnapshot(): GameEvent {
      return {
        eventType: 'game-snapshot',
        timestamp: '2026-05-09T00:00:00Z',
        userId: 'user-1',
        gameId: GAME_ID,
        gameName: 'Friday',
        status: 'ACTIVE',
        startTime: '2026-05-09T00:00:00Z',
        smallBlind: 25,
        bigBlind: 50,
        players: [],
        tableIds: [TABLE_ID],
      } as GameEvent;
    }

    function tableSnapshot(): GameEvent {
      return {
        eventType: 'table-snapshot',
        timestamp: '2026-05-09T00:00:01Z',
        userId: 'user-1',
        gameId: GAME_ID,
        table: {
          id: TABLE_ID,
          seats: [],
          status: 'PLAYING',
          handPhase: 'FLOP_BETTING',
          dealerPosition: 1,
          actionPosition: 2,
          smallBlindPosition: 2,
          bigBlindPosition: 3,
          lastRaiserPosition: null,
          currentBet: 0,
          minimumRaise: 50,
          handNumber: 7,
          phaseStartedAt: null,
          actionDeadline: null,
          rebuyDeadline: null,
          communityCards: [],
          pots: [],
        },
      } as GameEvent;
    }

    describe('amount to call', () => {
      function callAmount(): number | undefined {
        let result: number | undefined;
        service.getTableState(TABLE_ID).subscribe((t) => (result = t?.callAmount));
        return result;
      }

      function snapshotFacingBet(actionPosition: number | null): GameEvent {
        const event = tableSnapshot() as TableSnapshotEvent;
        const seatWith = (userId: string, currentBetAmount: number) => ({
          status: 'ACTIVE',
          player: { user: { id: userId }, chipCount: 1000 },
          currentBetAmount,
          isAllIn: false,
          cards: null,
        });
        // Seat 1 has bet 200; seat 2 has 50 in; seat 3 has matched the bet.
        event.table = {
          ...event.table,
          currentBet: 200,
          actionPosition,
          seats: [seatWith('a', 200), seatWith('b', 50), seatWith('c', 200)] as unknown as Table['seats'],
        };
        return event;
      }

      it('is what the seat on the clock still owes', () => {
        ws.events$.next(snapshotFacingBet(2));
        expect(callAmount()).toBe(150);
      });

      it('is zero for a seat that has already matched the bet', () => {
        ws.events$.next(snapshotFacingBet(3));
        expect(callAmount()).toBe(0);
      });

      it('is zero when nobody is on the clock', () => {
        ws.events$.next(snapshotFacingBet(null));
        expect(callAmount()).toBe(0);
      });
    });

    it('knows the blinds from the snapshots alone, without a hand-started event', () => {
      ws.events$.next(gameSnapshot());
      ws.events$.next(tableSnapshot());
      expect(blinds()).toEqual({ small: 25, big: 50 });
    });

    it('fills in the blinds of a table that was created before the game snapshot', () => {
      ws.events$.next(tableSnapshot());
      expect(blinds()).toEqual({ small: 0, big: 0 });
      ws.events$.next(gameSnapshot());
      expect(blinds()).toEqual({ small: 25, big: 50 });
    });

    it('asks for everyone\'s profile pictures when the game snapshot arrives', () => {
      ws.events$.next(gameSnapshot());
      expect(ws.sentCommands).toContainEqual({ commandId: 'get-profile-pictures', gameId: GAME_ID });
    });

    it('asks again when a new player joins the game', () => {
      ws.events$.next({
        eventType: 'player-joined',
        timestamp: '2026-05-09T00:00:02Z',
        gameId: GAME_ID,
        userId: 'user-9',
      } as GameEvent);
      expect(ws.sentCommands).toContainEqual({ commandId: 'get-profile-pictures', gameId: GAME_ID });
    });

    it('hands the profile picture answer to the picture service', () => {
      ws.events$.next({
        eventType: 'profile-pictures',
        timestamp: '2026-05-09T00:00:02Z',
        userId: 'user-1',
        gameId: GAME_ID,
        pictureFileIds: { 'user-2': 'file-7' },
      });
      const [ids, covered] = pictures.updatePictureFileIds.mock.calls[0];
      expect(ids).toEqual({ 'user-2': 'file-7' });
      expect([...covered]).toEqual([]);
    });

    it('still takes the blinds of each hand from hand-started', () => {
      ws.events$.next(gameSnapshot());
      ws.events$.next(handStarted([]));
      expect(blinds()).toEqual({ small: 5, big: 10 });
    });
  });

  describe('waiting for rebuys', () => {
    const DEADLINE = '2026-12-12T12:00:30Z';

    function table() {
      let result: import('./game-state.service').TableState | undefined;
      service.getTableState(TABLE_ID).subscribe((t) => (result = t));
      return result!;
    }

    function player(userId: string) {
      let result: import('./game-state.service').PlayerState | undefined;
      service.getPlayers().subscribe((players) => (result = players.get(userId)));
      return result;
    }

    function waitingForRebuys(userIds: string[]): GameEvent {
      return {
        eventType: 'waiting-for-rebuys',
        timestamp: '2026-12-12T12:00:00Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        userIds,
        deadline: DEADLINE,
      };
    }

    function buyIn(userId: string): GameEvent {
      return {
        eventType: 'player-buy-in',
        timestamp: '2026-12-12T12:00:05Z',
        gameId: GAME_ID,
        userId,
        amount: 5000,
        newChipCount: 5000,
      };
    }

    beforeEach(() => {
      // Seats the players at the table; both then lose everything.
      ws.events$.next(handStarted([seat(2, 'user-2', 0), seat(3, 'user-3', 0), seat(4, 'user-4', 500)]));
    });

    it('records who the table is waiting for and until when', () => {
      ws.events$.next(waitingForRebuys(['user-2', 'user-3']));

      expect(table().phase).toBe('PREDEAL');
      expect(table().rebuy).toEqual({ deadline: DEADLINE, userIds: ['user-2', 'user-3'] });
    });

    it('stops waiting for a player once they buy in', () => {
      ws.events$.next(waitingForRebuys(['user-2', 'user-3']));

      ws.events$.next(buyIn('user-2'));
      expect(table().rebuy).toEqual({ deadline: DEADLINE, userIds: ['user-3'] });

      ws.events$.next(buyIn('user-3'));
      expect(table().rebuy).toBeNull();
    });

    it('adds up everything a player has bought in for, for the stacks report', () => {
      ws.events$.next(buyIn('user-2'));
      ws.events$.next(buyIn('user-2'));
      let buyInTotal: number | undefined;
      service.getPlayers().subscribe((players) => (buyInTotal = players.get('user-2')?.buyInTotal));
      expect(buyInTotal).toBe(10000);
    });

    it('takes a player who did not rebuy out of their seat but keeps them in the game', () => {
      ws.events$.next(waitingForRebuys(['user-2']));

      ws.events$.next({
        eventType: 'player-unseated',
        timestamp: '2026-12-12T12:00:30Z',
        gameId: GAME_ID,
        userId: 'user-2',
        tableId: TABLE_ID,
        seatPosition: 2,
      });

      expect(player('user-2')).toEqual(expect.objectContaining({ tableId: null, seatPosition: null }));
      expect(table().seatSummaries.has(2)).toBe(false);
      expect(table().seatSummaries.has(4)).toBe(true);
      expect(table().rebuy).toBeNull();
    });

    it('clears the seat of a player who left the game', () => {
      ws.events$.next({
        eventType: 'player-left',
        timestamp: '2026-12-12T12:00:30Z',
        gameId: GAME_ID,
        userId: 'user-2',
        tableId: TABLE_ID,
        seatPosition: 2,
      });

      expect(player('user-2')).toEqual(expect.objectContaining({ tableId: null, seatPosition: null }));
      expect(table().seatSummaries.has(2)).toBe(false);
      expect(table().seatSummaries.has(4)).toBe(true);
    });

    it('marks a player away and back', () => {
      const awayChanged = (away: boolean) => ({
        eventType: 'player-away-changed' as const,
        timestamp: '2026-12-12T12:00:30Z',
        gameId: GAME_ID,
        userId: 'user-2',
        away,
      });

      ws.events$.next(awayChanged(true));
      expect(player('user-2')?.away).toBe(true);

      ws.events$.next(awayChanged(false));
      expect(player('user-2')?.away).toBe(false);
    });

    it('ends the wait when the table moves on', () => {
      ws.events$.next(waitingForRebuys(['user-2']));

      ws.events$.next({
        eventType: 'hand-phase-changed',
        timestamp: '2026-12-12T12:00:30Z',
        gameId: GAME_ID,
        tableId: TABLE_ID,
        oldPhase: 'PREDEAL',
        newPhase: 'DEAL',
      });

      expect(table().rebuy).toBeNull();
    });

    it('picks the wait up from a table snapshot after a refresh', () => {
      const seatOf = (userId: string, chipCount: number, status: string) => ({
        status: 'JOINED_WAITING',
        player: { user: { id: userId }, chipCount, status },
        currentBetAmount: 0,
        isAllIn: false,
        cards: null,
      });
      ws.events$.next({
        eventType: 'table-snapshot',
        timestamp: '2026-12-12T12:00:10Z',
        userId: 'user-4',
        gameId: GAME_ID,
        table: {
          id: TABLE_ID,
          seats: [seatOf('user-2', 0, 'BUYING_IN'), seatOf('user-3', 5000, 'ACTIVE'), seatOf('user-4', 500, 'ACTIVE')],
          status: 'PLAYING',
          handPhase: 'PREDEAL',
          dealerPosition: 1,
          actionPosition: null,
          smallBlindPosition: null,
          bigBlindPosition: null,
          lastRaiserPosition: null,
          currentBet: 0,
          minimumRaise: 0,
          handNumber: 1,
          phaseStartedAt: '2026-12-12T12:00:00Z',
          actionDeadline: null,
          rebuyDeadline: DEADLINE,
          communityCards: [],
          pots: [],
        },
      } as unknown as GameEvent);

      expect(table().rebuy).toEqual({ deadline: DEADLINE, userIds: ['user-2'] });
    });

    it('does not call the start of a hand PREDEAL, which would mean the deal is on hold', () => {
      expect(table().phase).toBe('DEAL');
      expect(table().rebuy).toBeNull();
    });
  });
});
