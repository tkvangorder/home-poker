import { TestBed } from '@angular/core/testing';
import { Subscription } from 'rxjs';
import { GameWebSocketService } from './game-websocket.service';
import { UserService } from '../user/user-service';

/** Stands in for the browser's WebSocket; the test plays the server. */
class FakeSocket {
  static all: FakeSocket[] = [];
  static get last(): FakeSocket {
    return FakeSocket.all[FakeSocket.all.length - 1];
  }

  readyState = 0;
  sent: string[] = [];
  onopen?: (e: unknown) => void;
  onclose?: (e: unknown) => void;
  onerror?: (e: unknown) => void;
  onmessage?: (e: unknown) => void;

  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }

  accept() {
    this.readyState = 1;
    this.onopen?.({});
  }
  serverCloses(code: number, wasClean = true) {
    this.readyState = 3;
    this.onclose?.({ code, wasClean });
  }
  receive(event: object) {
    this.onmessage?.({ data: JSON.stringify(event) });
  }
}

describe('GameWebSocketService reconnecting', () => {
  const realWebSocket = globalThis.WebSocket;
  const command = { commandId: 'get-game-state', gameId: 'game-1' } as const;
  let service: GameWebSocketService;
  let subscription: Subscription;
  let completed: boolean;

  beforeEach(() => {
    jest.useFakeTimers();
    FakeSocket.all = [];
    globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
    TestBed.configureTestingModule({
      providers: [
        GameWebSocketService,
        { provide: UserService, useValue: { getCurrentUser: () => ({ token: 'tok' }) } },
      ],
    });
    service = TestBed.inject(GameWebSocketService);
    completed = false;
    subscription = service.connect('game-1').subscribe({ complete: () => (completed = true) });
    FakeSocket.last.accept();
  });

  afterEach(() => {
    subscription.unsubscribe();
    globalThis.WebSocket = realWebSocket;
    jest.useRealTimers();
  });

  it('reconnects when a stopping server closes the socket cleanly', () => {
    FakeSocket.last.serverCloses(1001);
    expect(FakeSocket.all).toHaveLength(1);

    jest.advanceTimersByTime(1000);

    expect(FakeSocket.all).toHaveLength(2);
    expect(completed).toBe(false);
  });

  it('reconnects when the connection is lost', () => {
    FakeSocket.last.serverCloses(1006, false);
    jest.advanceTimersByTime(1000);

    expect(FakeSocket.all).toHaveLength(2);
  });

  it.each([1008, 1009])('stays away after close code %i', (code) => {
    FakeSocket.last.serverCloses(code);
    jest.advanceTimersByTime(60_000);

    expect(FakeSocket.all).toHaveLength(1);
    expect(completed).toBe(true);
  });

  it('does not reconnect after the player leaves the page', () => {
    const socket = FakeSocket.last;
    service.disconnect();
    socket.serverCloses(1005);
    jest.advanceTimersByTime(60_000);

    expect(FakeSocket.all).toHaveLength(1);
  });

  it('keeps trying for about two minutes while the server is down, then gives up', () => {
    FakeSocket.last.serverCloses(1001);
    for (let second = 0; second < 300; second++) {
      jest.advanceTimersByTime(1000);
      if (FakeSocket.last.readyState === 0) {
        FakeSocket.last.serverCloses(1006, false);
      }
    }

    expect(FakeSocket.all).toHaveLength(26);
    expect(completed).toBe(true);
  });

  it('counts retries afresh after each successful connection', () => {
    for (let drop = 0; drop < 40; drop++) {
      FakeSocket.last.receive({ eventType: 'game-message' });
      FakeSocket.last.serverCloses(1006, false);
      jest.advanceTimersByTime(1000);
      FakeSocket.last.accept();
    }

    expect(FakeSocket.all).toHaveLength(41);
  });

  it('drops commands sent while the socket is down instead of sending them later', () => {
    service.sendCommand(command);
    expect(FakeSocket.last.sent).toHaveLength(1);

    FakeSocket.last.serverCloses(1001);
    service.sendCommand(command);
    jest.advanceTimersByTime(1000);
    service.sendCommand(command);
    FakeSocket.last.accept();

    expect(FakeSocket.last.sent).toHaveLength(0);
    service.sendCommand(command);
    expect(FakeSocket.last.sent).toHaveLength(1);
  });
});
