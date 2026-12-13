import { Injectable, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { GameEvent } from '../game/game-events';
import { GameStateService } from '../game/game-state.service';
import { SoundService } from './sound.service';
import { countdownCues, cueForAction } from './sound-cues';

/** Gap between the sounds of cards dealt in one go. */
const CARD_GAP_MS = 110;

/**
 * Turns what happens at the local player's table into sound. It listens to the
 * game's event stream rather than to the table renderer, so sound keeps working
 * when the table isn't on screen (e.g. the leaderboard tab on a phone).
 *
 * Only the table the local player is seated at makes noise; a spectator hears
 * every table they receive events for.
 */
@Injectable({
  providedIn: 'root',
})
export class TableSoundDirector {
  private readonly gameState = inject(GameStateService);
  private readonly sound = inject(SoundService);

  private subscriptions: Subscription[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];
  private userId = '';
  private myTableId: string | null = null;

  start(userId: string): void {
    this.stop();
    this.userId = userId;
    this.subscriptions = [
      this.gameState.getPlayers().subscribe((players) => {
        this.myTableId = players.get(userId)?.tableId ?? null;
      }),
      this.gameState.getEvents().subscribe((event) => this.onEvent(event)),
    ];
  }

  stop(): void {
    for (const s of this.subscriptions) s.unsubscribe();
    this.subscriptions = [];
    this.clearCountdown();
    this.myTableId = null;
  }

  private onEvent(event: GameEvent): void {
    if ('tableId' in event && this.myTableId != null && event.tableId !== this.myTableId) return;

    switch (event.eventType) {
      case 'action-on-player': {
        this.clearCountdown();
        const own = event.userId === this.userId;
        if (own) this.sound.play('your-turn');
        const totalMs = Date.parse(event.actionDeadline) - Date.now();
        if (!Number.isFinite(totalMs) || totalMs <= 0) break;
        for (const cue of countdownCues(totalMs, own)) {
          this.timers.push(setTimeout(() => this.sound.play(cue.cue, cue.volume), cue.atMs));
        }
        break;
      }

      case 'player-acted': {
        this.clearCountdown();
        const cue = cueForAction(event.action.type, event.resultingStatus);
        if (cue) this.sound.play(cue);
        break;
      }

      case 'blind-posted':
        this.sound.play('blind');
        break;

      case 'hole-cards-dealt':
        // Only your own two cards make a sound; one per seat would be a drum roll.
        if (event.userId === this.userId) this.playCards(2);
        break;

      case 'community-cards-dealt':
        this.playCards(event.cards.length);
        break;

      case 'cards-shown':
        // A hand (or a single card) is turned over.
        this.playCards(event.cards.length);
        break;

      case 'showdown-result': {
        this.clearCountdown();
        const ownWin = event.potResults.some((pot) => pot.winners.some((w) => w.userId === this.userId));
        this.sound.play(ownWin ? 'win-own' : 'win');
        break;
      }

      // Anything that ends the current turn without an action also ends its countdown.
      case 'betting-round-complete':
      case 'hand-complete':
      case 'hand-started':
      case 'game-status-changed':
      case 'table-status-changed':
        this.clearCountdown();
        break;
    }
  }

  private playCards(count: number): void {
    for (let i = 0; i < count; i++) {
      setTimeout(() => this.sound.play('card'), i * CARD_GAP_MS);
    }
  }

  private clearCountdown(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }
}
