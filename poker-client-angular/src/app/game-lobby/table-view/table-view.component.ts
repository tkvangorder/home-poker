import { Component, EventEmitter, Input, Output } from '@angular/core';

import { PhaserTableComponent } from '../phaser-table/phaser-table.component';
import { TableState, PlayerState } from '../../game/game-state.service';
import { GameStatus } from '../../game/game-models';
import { CountdownComponent } from '../rebuy-wait/countdown.component';
import { rebuyWaitText } from '../rebuy-wait/rebuy-wait';
import { ChatHintsComponent } from '../chat-hints/chat-hints.component';
import { ClientGameMessage, UserMessageEvent } from '../../game/game-events';

@Component({
  selector: 'app-table-view',
  imports: [PhaserTableComponent, CountdownComponent, ChatHintsComponent],
  templateUrl: './table-view.component.html',
  styleUrl: './table-view.component.css',
})
export class TableViewComponent {
  @Input() tableState: TableState | null = null;
  @Input() players: PlayerState[] = [];
  @Input() gameStatus: GameStatus | null = null;
  @Input() currentUserId: string = '';
  /** The game's message log; chat is hinted over the table as it arrives. */
  @Input() messages: Array<ClientGameMessage | UserMessageEvent> = [];
  /** The player tapped hole cards to show them to the table: the card indexes (0 and/or 1). */
  @Output() showCards = new EventEmitter<number[]>();
  /** The player picked an emote from the menu on their seat. */
  @Output() sendEmote = new EventEmitter<string>();
  /** The player picked something to throw and who to throw it at. */
  @Output() throwItem = new EventEmitter<{ item: string; targetUserId: string }>();

  get showOverlay(): boolean {
    return this.gameStatus === 'PAUSED' || this.gameStatus === 'BALANCING';
  }

  get overlayText(): string {
    if (this.gameStatus === 'PAUSED') return 'Game Paused';
    if (this.gameStatus === 'BALANCING') return 'Rebalancing Tables...';
    return '';
  }

  /** Who the table is holding the next deal for, or null when it is not waiting on a rebuy. */
  get rebuyText(): string | null {
    const rebuy = this.tableState?.rebuy;
    if (!rebuy || this.showOverlay) return null;
    const names = new Map(this.players.map((p) => [p.userId, p.displayName]));
    return rebuyWaitText(rebuy.userIds, names, this.currentUserId);
  }
}
