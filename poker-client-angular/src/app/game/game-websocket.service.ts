import { Injectable } from '@angular/core';
import { webSocket, WebSocketSubject } from 'rxjs/webSocket';
import { Observable, Subject, defer, timer, throwError, EMPTY } from 'rxjs';
import { catchError, concatWith, retry, tap } from 'rxjs/operators';
import { UserService } from '../user/user-service';
import { GameEvent } from './game-events';
import { GameCommand } from './game-commands';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

/**
 * Close codes after which the server does not want this client back: it broke a rule (1008) or
 * sent a message that was too long (1009). After any other close, such as a server restart, the
 * client reconnects.
 */
const FINAL_CLOSE_CODES = [1008, 1009];

/** Waits of 1, 2, 4, then 5 seconds: about two minutes in all, as long as the server keeps the seat. */
const MAX_RETRIES = 25;
const MAX_RETRY_DELAY_MS = 5000;

@Injectable({
  providedIn: 'root',
})
export class GameWebSocketService {
  // Use `any` internally since WebSocketSubject is bidirectional but we
  // send GameCommand and receive GameEvent as different shapes.
  private socket$: WebSocketSubject<any> | null = null;
  private open = false;
  private connectionStatus$ = new Subject<ConnectionStatus>();

  constructor(private userService: UserService) {}

  getConnectionStatus(): Observable<ConnectionStatus> {
    return this.connectionStatus$.asObservable();
  }

  /**
   * Builds the game WebSocket URL relative to the page origin. In production
   * the Spring server serves both the client and the WebSocket endpoint; under
   * `ng serve` the dev proxy forwards `/ws` to the server.
   */
  buildSocketUrl(gameId: string, token: string): string {
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    return `${scheme}://${window.location.host}/ws/games/${gameId}?token=${token}`;
  }

  connect(gameId: string): Observable<GameEvent> {
    const user = this.userService.getCurrentUser();
    if (!user?.token) {
      this.connectionStatus$.next('error');
      return EMPTY;
    }

    this.disconnect();
    this.connectionStatus$.next('connecting');

    const url = this.buildSocketUrl(gameId, user.token);

    let closeCode: number | null = null;

    const socket$: WebSocketSubject<any> = webSocket({
      url,
      openObserver: {
        next: () => {
          this.open = true;
          this.connectionStatus$.next('connected');
        },
      },
      closeObserver: {
        next: (event) => {
          closeCode = event.code;
          // A socket we replaced may report its close after the new one is open.
          if (this.socket$ === socket$ || this.socket$ === null) {
            this.open = false;
            this.connectionStatus$.next('disconnected');
          }
        },
      },
    });
    this.socket$ = socket$;

    // A clean close completes the stream, which retry() would take as the end.
    const reconnectAfterClose$ = defer(() =>
      this.socket$ === socket$ && !FINAL_CLOSE_CODES.includes(closeCode ?? 0)
        ? throwError(() => new Error(`The server closed the socket (${closeCode})`))
        : EMPTY
    );

    return (socket$ as Observable<GameEvent>).pipe(
      concatWith(reconnectAfterClose$),
      tap({
        error: () => this.connectionStatus$.next('error'),
      }),
      retry({
        count: MAX_RETRIES,
        // Start counting again once connected, or a long evening would use the retries up.
        resetOnSuccess: true,
        delay: (_error, retryCount) => {
          this.connectionStatus$.next('connecting');
          return timer(Math.min(1000 * Math.pow(2, retryCount - 1), MAX_RETRY_DELAY_MS));
        },
      }),
      catchError(() => {
        this.connectionStatus$.next('error');
        return EMPTY;
      })
    );
  }

  /**
   * Does nothing while the socket is down. The socket would otherwise hold the command back and
   * send it on reconnecting, when a fold meant for one hand could land in the next.
   */
  sendCommand(command: GameCommand): void {
    if (this.socket$ && this.open) {
      this.socket$.next(command);
    }
  }

  disconnect(): void {
    if (this.socket$) {
      this.socket$.complete();
      this.socket$ = null;
      this.open = false;
      this.connectionStatus$.next('disconnected');
    }
  }
}
