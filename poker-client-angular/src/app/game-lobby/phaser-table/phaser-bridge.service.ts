import { BehaviorSubject, Subject } from 'rxjs';
import { TableState, PlayerState } from '../../game/game-state.service';
import { AmountDisplay } from '../action-panel/bet-format';

export class PhaserBridgeService {
  readonly tableState$ = new BehaviorSubject<TableState | null>(null);
  readonly players$ = new BehaviorSubject<PlayerState[]>([]);
  readonly currentUserId$ = new BehaviorSubject<string>('');
  /** Profile picture URLs by user ID, for the players who have one. */
  readonly pictures$ = new BehaviorSubject<ReadonlyMap<string, string>>(new Map());

  /** The player's "show amounts in" setting: dollars, big blinds or both. */
  readonly amountDisplay$ = new BehaviorSubject<AmountDisplay>('DOLLARS');

  /**
   * The player asked to show hole cards to the table: the card indexes (0 and/or 1) they
   * tapped. The one thing that flows from the table back to Angular.
   */
  readonly showCards$ = new Subject<number[]>();

  requestShowCards(cardIndexes: number[]): void {
    this.showCards$.next(cardIndexes);
  }

  updateAmountDisplay(display: AmountDisplay): void {
    if (display !== this.amountDisplay$.value) this.amountDisplay$.next(display);
  }

  updateTableState(state: TableState | null): void {
    this.tableState$.next(state);
  }

  updatePlayers(players: PlayerState[]): void {
    this.players$.next(players);
  }

  updateCurrentUserId(userId: string): void {
    this.currentUserId$.next(userId);
  }

  updatePicture(userId: string, url: string | null): void {
    const pictures = new Map(this.pictures$.value);
    if (url) pictures.set(userId, url);
    else pictures.delete(userId);
    this.pictures$.next(pictures);
  }

  destroy(): void {
    this.tableState$.complete();
    this.players$.complete();
    this.currentUserId$.complete();
    this.pictures$.complete();
    this.amountDisplay$.complete();
    this.showCards$.complete();
  }
}
