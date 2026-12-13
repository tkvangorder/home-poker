import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { GameStateService, PlayerState, TableState } from '../game/game-state.service';
import { GameWebSocketService, ConnectionStatus } from '../game/game-websocket.service';
import { UserService } from '../user/user-service';
import { GameStatus } from '../game/game-models';
import { PokerRestClient } from '../rest/poker-rest-client';
import { LangUtils } from '../lib/lang.utils';
import { PlayerAction } from '../game/game-commands';
import { LeaderboardPanelComponent } from './leaderboard-panel/leaderboard-panel.component';
import { MessagesPanelComponent } from './messages-panel/messages-panel.component';
import { TableViewComponent } from './table-view/table-view.component';
import { ActionPanelComponent } from './action-panel/action-panel.component';
import { SoundService } from '../sound/sound.service';
import { TableSoundDirector } from '../sound/table-sound-director.service';
import { BuyInDialogComponent } from './buy-in-dialog/buy-in-dialog.component';
import { BuyInPrompt, buyInPrompt, shouldGiveUpSeat } from './buy-in-dialog/buy-in-prompt';
import { Observable, Subscription, combineLatest, map, distinctUntilChanged } from 'rxjs';

type ActiveTab = 'table' | 'leaderboard' | 'messages';

@Component({
  selector: 'app-game-lobby',
  imports: [CommonModule, FormsModule, LeaderboardPanelComponent, MessagesPanelComponent, TableViewComponent, ActionPanelComponent, BuyInDialogComponent],
  templateUrl: './game-lobby.component.html',
})
export class GameLobbyComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private gameStateService = inject(GameStateService);
  private webSocketService = inject(GameWebSocketService);
  private userService = inject(UserService);
  private pokerClient = inject(PokerRestClient);
  private sound = inject(SoundService);
  private soundDirector = inject(TableSoundDirector);

  gameId = '';
  maxBuyIn = 0;
  gameStatus$ = this.gameStateService.getGameStatus();
  players$ = this.gameStateService.getPlayers();
  tables$ = this.gameStateService.getTables();
  messages$ = this.gameStateService.getMessages();
  connectionStatus$ = this.webSocketService.getConnectionStatus();
  soundMuted$ = this.sound.getMuted();

  activeTab: ActiveTab = 'leaderboard';
  selectedTableId: string | null = null;

  myTableId$!: Observable<string | null>;
  myTableState$!: Observable<TableState | null>;
  myChipCount$!: Observable<number>;
  mySeatPosition$!: Observable<number | null>;
  /** True while the local player is marked away (they let their action timer run out). */
  myAway$!: Observable<boolean>;

  /** Whether the local player needs chips before they can play, and why. */
  buyInPrompt$!: Observable<BuyInPrompt>;
  /** While the local player's table is holding the next hand for their rebuy: when that ends. */
  myRebuyDeadline$!: Observable<string | null>;
  /** Players who hold a seat; the server needs two before the game can start. */
  seatedCount$!: Observable<number>;
  /** The player chose "Just watch"; the dialog stays closed until they ask for it or get chips. */
  buyInDismissed = false;
  /** True while the add-on dialog (more chips for a player who still has some) is open. */
  addOnOpen = false;

  /** The latest value of `myRebuyDeadline$`. */
  private myRebuyDeadline: string | null = null;
  /** The rebuy wait we already answered by giving up the seat. */
  private gaveUpSeatFor: string | null = null;
  private rebuyWaitSubscription: Subscription | null = null;

  /** Chat messages from other players that arrived while the messages panel was hidden. */
  unreadChat = 0;
  /** How many chat messages from other players have arrived, and how many of those were seen. */
  private chatReceived = 0;
  private chatSeen = 0;
  private gameStatus: GameStatus | null = null;
  private chatSubscription: Subscription | null = null;

  get isAdmin(): boolean {
    const user = this.userService.getCurrentUser();
    return user?.roles?.includes('ADMIN') ?? false;
  }

  get currentUserId(): string {
    return this.userService.getCurrentUser()?.id ?? '';
  }

  ngOnInit(): void {
    this.gameId = this.route.snapshot.paramMap.get('gameId') ?? '';
    if (this.gameId) {
      this.gameStateService.connectToGame(this.gameId);
      this.soundDirector.start(this.currentUserId);
      this.pokerClient.getGame(this.gameId).subscribe(details => {
        this.maxBuyIn = details.maxBuyIn;
      });
    }

    this.myTableId$ = this.players$.pipe(
      map(players => players.get(this.currentUserId)?.tableId ?? null),
      distinctUntilChanged()
    );

    this.myTableState$ = combineLatest([this.tables$, this.myTableId$]).pipe(
      map(([tables, myTableId]) => {
        const tableId = this.selectedTableId ?? myTableId;
        return tableId ? (tables.get(tableId) ?? null) : null;
      })
    );

    this.myChipCount$ = this.players$.pipe(
      map(players => players.get(this.currentUserId)?.chipCount ?? 0),
      distinctUntilChanged()
    );

    this.myAway$ = this.players$.pipe(
      map(players => players.get(this.currentUserId)?.away === true),
      distinctUntilChanged(),
    );

    this.mySeatPosition$ = this.players$.pipe(
      map(players => players.get(this.currentUserId)?.seatPosition ?? null),
      distinctUntilChanged()
    );

    this.buyInPrompt$ = combineLatest([this.gameStatus$, this.players$, this.tables$]).pipe(
      map(([gameStatus, players, tables]) => {
        const player = players.get(this.currentUserId) ?? null;
        const table = player?.tableId ? tables.get(player.tableId) : undefined;
        const seatStatus = player?.seatPosition != null
          ? table?.seatSummaries.get(player.seatPosition)?.status ?? null
          : null;
        // Having chips again re-arms the dialog for the next time they run out.
        if (player && player.chipCount > 0) this.buyInDismissed = false;
        // Out of chips (or out of the game): the buy-in prompt takes over from an open add-on.
        else this.addOnOpen = false;
        return buyInPrompt({ gameStatus, player, tablePhase: table?.phase ?? null, seatStatus });
      }),
      distinctUntilChanged()
    );

    this.myRebuyDeadline$ = combineLatest([this.players$, this.tables$]).pipe(
      map(([players, tables]) => {
        const tableId = players.get(this.currentUserId)?.tableId;
        const rebuy = tableId ? tables.get(tableId)?.rebuy : null;
        return rebuy?.userIds.includes(this.currentUserId) ? rebuy.deadline : null;
      }),
      distinctUntilChanged()
    );

    this.rebuyWaitSubscription = this.myRebuyDeadline$.subscribe(deadline => {
      this.myRebuyDeadline = deadline;
      this.giveUpSeatIfWatching();
    });

    this.chatSubscription = combineLatest([this.messages$, this.gameStatus$]).subscribe(([messages, status]) => {
      this.gameStatus = status;
      this.chatReceived = messages.filter(
        m => m.eventType === 'game-message' && m.kind === 'chat' && m.senderId !== this.currentUserId
      ).length;
      this.updateUnreadChat();
    });

    this.seatedCount$ = this.players$.pipe(
      map(players => Array.from(players.values()).filter(p => p.tableId != null).length),
      distinctUntilChanged()
    );
  }

  ngOnDestroy(): void {
    this.rebuyWaitSubscription?.unsubscribe();
    this.chatSubscription?.unsubscribe();
    this.soundDirector.stop();
    this.gameStateService.disconnect();
  }

  isActiveGame(status: GameStatus | null): boolean {
    return status === 'ACTIVE' || status === 'BALANCING' || status === 'PAUSED';
  }

  isPreGame(status: GameStatus | null): boolean {
    return status === 'SCHEDULED' || status === 'SEATING' || status === null;
  }

  sendGameCommand(commandId: string): void {
    this.webSocketService.sendCommand({
      commandId: commandId as any,
      gameId: this.gameId,
    });
  }


  buyIn(amount: number): void {
    this.webSocketService.sendCommand({
      commandId: 'buy-in',
      gameId: this.gameId,
      amount: LangUtils.asCents(amount),
    });
  }

  toggleSound(): void {
    this.sound.toggleMuted();
    // Confirm un-muting with a sound, which also tells the user what to expect.
    if (!this.sound.muted) this.sound.play('call');
  }

  /** The local player was marked away for letting their timer run out, and is back. */
  imBack(): void {
    this.webSocketService.sendCommand({ commandId: 'im-back', gameId: this.gameId });
  }

  watchInstead(): void {
    this.buyInDismissed = true;
    this.giveUpSeatIfWatching();
  }

  /**
   * A busted player who would rather watch frees their seat, so the table does not
   * hold the next hand for them. Runs when they choose to watch and when their table
   * starts waiting, because either can happen first.
   */
  private giveUpSeatIfWatching(): void {
    if (!shouldGiveUpSeat(this.buyInDismissed, this.myRebuyDeadline, this.gaveUpSeatFor)) return;
    this.gaveUpSeatFor = this.myRebuyDeadline;
    this.webSocketService.sendCommand({ commandId: 'give-up-seat', gameId: this.gameId });
  }

  /**
   * Cents the local player may still add to a stack of `chipCount`: 0 when they are
   * at the maximum, null while the maximum is not known yet.
   */
  addOnRoom(chipCount: number): number | null {
    return this.maxBuyIn > 0 ? Math.max(0, this.maxBuyIn - chipCount) : null;
  }

  openAddOn(): void {
    this.addOnOpen = true;
  }

  addOn(amount: number): void {
    this.addOnOpen = false;
    this.buyIn(amount);
  }

  reopenBuyIn(): void {
    this.buyInDismissed = false;
  }

  sendPlayerAction(action: PlayerAction, tableId: string): void {
    this.webSocketService.sendCommand({
      commandId: 'player-action-command',
      gameId: this.gameId,
      tableId,
      action,
    });
  }

  /** Turn the chosen hole cards (0 and/or 1) face up for the whole table. */
  sendShowCards(cardIndexes: number[], tableId: string): void {
    this.webSocketService.sendCommand({
      commandId: 'show-cards',
      gameId: this.gameId,
      tableId,
      cardIndexes,
    });
  }

  /** Play an emote over the player's own seat. */
  sendEmote(emote: string, tableId: string): void {
    this.webSocketService.sendCommand({ commandId: 'send-emote', gameId: this.gameId, tableId, emote });
  }

  /** Throw something at another player at the table. */
  sendThrowItem(item: string, targetUserId: string, tableId: string): void {
    this.webSocketService.sendCommand({
      commandId: 'throw-item',
      gameId: this.gameId,
      tableId,
      item,
      targetUserId,
    });
  }

  leaveGame(): void {
    this.webSocketService.sendCommand({
      commandId: 'leave-game',
      gameId: this.gameId,
    });
    this.router.navigate(['/home']);
  }

  selectTable(tableId: string): void {
    this.selectedTableId = tableId;
  }

  setActiveTab(tab: ActiveTab): void {
    this.activeTab = tab;
    this.updateUnreadChat();
  }

  /** Say something to everyone in the game. */
  sendChat(message: string): void {
    this.webSocketService.sendCommand({
      commandId: 'send-chat-message',
      gameId: this.gameId,
      message,
    });
  }

  /** Before the game starts the messages panel is always on screen; after that it is a tab. */
  private updateUnreadChat(): void {
    const messagesOnScreen = this.isPreGame(this.gameStatus) || this.activeTab === 'messages';
    if (messagesOnScreen) this.chatSeen = this.chatReceived;
    this.unreadChat = Math.max(0, this.chatReceived - this.chatSeen);
  }

  getPlayersArray(players: Map<string, PlayerState> | null): PlayerState[] {
    if (!players) return [];
    return Array.from(players.values()).sort((a, b) => b.chipCount - a.chipCount);
  }

  getTablesArray(tables: Map<string, TableState>): TableState[] {
    return Array.from(tables.values());
  }

  formatChips(cents: number): string {
    return LangUtils.formatCurrency(cents);
  }

  getStatusBadgeClass(status: GameStatus | null): string {
    switch (status) {
      case 'ACTIVE': return 'badge-success';
      case 'PAUSED': return 'badge-warning';
      case 'SEATING': return 'badge-info';
      case 'SCHEDULED': return 'badge-neutral';
      case 'COMPLETED': return 'badge-ghost';
      default: return 'badge-neutral';
    }
  }

  getConnectionBadgeClass(status: ConnectionStatus): string {
    switch (status) {
      case 'connected': return 'badge-success';
      case 'connecting': return 'badge-warning';
      case 'error': return 'badge-error';
      default: return 'badge-neutral';
    }
  }
}
