import {
  Component,
  AfterViewInit,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  Input,
  Output,
  EventEmitter,
  ViewChild,
  ElementRef,
  NgZone,
  inject,
} from '@angular/core';
import { Subscription } from 'rxjs';
import Phaser from 'phaser';
import { PhaserBridgeService } from './phaser-bridge.service';
import { BootScene } from './scenes/boot.scene';
import { PokerTableScene } from './scenes/poker-table.scene';
import { TableState, PlayerState } from '../../game/game-state.service';
import { UserPictureService } from '../../user/user-picture.service';
import { TableSettingsService } from '../table-settings.service';

@Component({
  selector: 'app-phaser-table',
  standalone: true,
  template: '<div #gameContainer class="w-full h-full"></div>',
  styles: [':host { display: block; width: 100%; height: 100%; }'],
})
export class PhaserTableComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('gameContainer', { static: true }) gameContainer!: ElementRef<HTMLDivElement>;

  @Input({ required: true }) tableState!: TableState;
  @Input({ required: true }) players!: PlayerState[];
  @Input() currentUserId: string = '';
  /** The player tapped hole cards to show them to the table: the card indexes (0 and/or 1). */
  @Output() showCards = new EventEmitter<number[]>();

  private game: Phaser.Game | null = null;
  private bridge = new PhaserBridgeService();
  /** Phaser runs outside the zone; come back in before telling Angular. */
  private readonly showCardsSubscription = this.bridge.showCards$.subscribe((cardIndexes) =>
    this.ngZone.run(() => this.showCards.emit(cardIndexes)),
  );
  private readonly pictureService = inject(UserPictureService);
  /** Amounts on the table follow the same dollars / blinds setting as the action panel. */
  private readonly settingsSubscription = inject(TableSettingsService).settings$.subscribe((settings) =>
    this.bridge.updateAmountDisplay(settings.display),
  );
  /** One picture subscription per player seen at this table. */
  private readonly pictureSubscriptions = new Map<string, Subscription>();

  constructor(private ngZone: NgZone) {}

  ngAfterViewInit(): void {
    // Push initial state before Phaser starts
    this.bridge.updateTableState(this.tableState);
    this.bridge.updatePlayers(this.players);
    this.bridge.updateCurrentUserId(this.currentUserId);
    this.watchPictures();

    // Run Phaser outside Angular zone to avoid unnecessary change detection
    this.ngZone.runOutsideAngular(() => {
      const bridge = this.bridge;

      // Custom PokerTableScene that receives bridge via closure
      class WiredPokerTableScene extends PokerTableScene {
        override init(): void {
          super.init({ bridge });
        }
      }

      this.game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: this.gameContainer.nativeElement,
        transparent: true,
        scale: {
          mode: Phaser.Scale.RESIZE,
          width: '100%',
          height: '100%',
        },
        scene: [BootScene, WiredPokerTableScene],
        audio: { noAudio: true },
        banner: false,
      });
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['tableState']) {
      this.bridge.updateTableState(this.tableState);
    }
    if (changes['players']) {
      this.bridge.updatePlayers(this.players);
      this.watchPictures();
    }
    if (changes['currentUserId']) {
      this.bridge.updateCurrentUserId(this.currentUserId);
    }
  }

  ngOnDestroy(): void {
    if (this.game) {
      this.game.destroy(true);
      this.game = null;
    }
    this.settingsSubscription.unsubscribe();
    this.showCardsSubscription.unsubscribe();
    for (const sub of this.pictureSubscriptions.values()) sub.unsubscribe();
    this.pictureSubscriptions.clear();
    this.bridge.destroy();
  }

  /** Start following the profile picture of every player we have not seen yet. */
  private watchPictures(): void {
    for (const player of this.players ?? []) {
      if (this.pictureSubscriptions.has(player.userId)) continue;
      this.pictureSubscriptions.set(
        player.userId,
        this.pictureService.observe(player.userId).subscribe((url) => this.bridge.updatePicture(player.userId, url)),
      );
    }
  }
}
