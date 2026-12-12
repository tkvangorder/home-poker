import { BehaviorSubject } from 'rxjs';
import { TableState, PlayerState } from '../../game/game-state.service';

export class PhaserBridgeService {
  readonly tableState$ = new BehaviorSubject<TableState | null>(null);
  readonly players$ = new BehaviorSubject<PlayerState[]>([]);
  readonly currentUserId$ = new BehaviorSubject<string>('');
  /** Profile picture URLs by user ID, for the players who have one. */
  readonly pictures$ = new BehaviorSubject<ReadonlyMap<string, string>>(new Map());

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
  }
}
