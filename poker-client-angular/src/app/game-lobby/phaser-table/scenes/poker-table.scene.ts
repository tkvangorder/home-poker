import Phaser from 'phaser';
import { Subscription } from 'rxjs';
import { PhaserBridgeService } from '../phaser-bridge.service';
import { TableState, PlayerState } from '../../../game/game-state.service';
import { AnticEvent, PotResult } from '../../../game/game-events';
import { TableFelt } from '../game-objects/table-felt';
import { SeatDisplay } from '../game-objects/seat-display';
import { CommunityCards } from '../game-objects/community-cards';
import { PotDisplay } from '../game-objects/pot-display';
import { DealerButton } from '../game-objects/dealer-button';
import { BetChip } from '../game-objects/bet-chip';
import { WinnerBanner } from '../game-objects/winner-banner';
import { ActionCallout } from '../game-objects/action-callout';
import { AnticOption, AnticsMenu } from '../game-objects/antics-menu';
import { AnticsLayer } from '../game-objects/antics-layer';
import {
  EMOTES, THROWABLES, ThrowableDef, cooldownSecondsLeft, findEmote, findThrowable,
} from '../utils/antics';
import {
  buildShowdownStages, formatStageLine2, ShowdownStage, stageCaption, stageHeadline,
} from '../utils/showdown-sequence';
import { matchWinningCards } from '../utils/card-match';
import { canShowCards } from '../../../game/shown-cards';
import { computeBadgeState, badgeTextColor } from '../utils/action-badge-state';
import { getAllSeatPositions, MAX_SEATS, SeatPosition } from '../utils/seat-layout';
import { chipStackFor } from '../utils/chip-stack';
import { secondsLabel, timerLevel } from '../utils/timer-style';
import { avatarTextureKey, circularAvatarCanvas } from '../utils/avatar-texture';
import { CHIP_TEX_H, CHIP_TEX_W, ensureTextures, TEX } from '../textures';
import { DISPLAY_FONT, PALETTE, PALETTE_CSS, formatChips, prefersReducedMotion, setChipFormat } from '../table-theme';

const SHOWDOWN_STAGE_MS = 4000;
/** Share of the way from a seat to the table centre at which its bet sits. */
const BET_LINE_T = 0.44;
const DEAL_STAGGER_MS = 70;
const CHIP_FLIGHT_MS = 420;
const PAYOUT_CHIPS = 12;

export class PokerTableScene extends Phaser.Scene {
  private bridge!: PhaserBridgeService;
  private tableFelt!: TableFelt;
  private spotlight!: Phaser.GameObjects.Image;
  private seats: SeatDisplay[] = [];
  private betChips: BetChip[] = [];
  private callouts: ActionCallout[] = [];
  private communityCards!: CommunityCards;
  private potDisplay!: PotDisplay;
  private winnerBanner!: WinnerBanner;
  private dealerButton!: DealerButton;
  private sparks!: Phaser.GameObjects.Particles.ParticleEmitter;
  private confetti!: Phaser.GameObjects.Particles.ParticleEmitter;

  private subscriptions: Subscription[] = [];
  private currentTableState: TableState | null = null;
  private currentPlayers: PlayerState[] = [];
  private currentUserId = '';
  /** Picture URL each player's avatar texture was (or is being) built from. */
  private avatarUrls = new Map<string, string>();
  /** Ready avatar texture per player. */
  private avatarKeys = new Map<string, string>();
  private avatarVersion = 0;
  private readonly reducedMotion = prefersReducedMotion();

  // Layout cache
  private cx = 0;
  private cy = 0;
  private tableRx = 0;
  private tableRy = 0;
  private unit = 0;
  private seatPositions: SeatPosition[] = [];
  private dealerButtonRadius = 10;
  private flyingChipWidth = 20;

  // Timer tracking
  private timerDeadlineMs: number | null = null;
  private timerTotalMs = 30000;

  /** Last actionSeq announced per seat, so each action pops its callout exactly once. */
  private lastSeenActionSeq: number[] = [];
  /** Hand the table was last drawn for; a change means "new hand", not "chips moved". */
  private renderedHandNumber: number | null = null;
  /** Seat the turn spotlight is on, or null when nobody is on the clock. */
  private spotlightSeat: number | null = null;
  /** Index of the seat the person at this screen sits in, or null when they only watch. */
  private localSeatIdx: number | null = null;
  private showCursorOn = false;

  // Emotes and throwables.
  private anticsMenu!: AnticsMenu;
  private anticsLayer!: AnticsLayer;
  private anticsEnabled = true;
  /** Who sits in each seat (index = position - 1), or null for an open seat. */
  private seatUserIds: Array<string | null> = [];
  /** The throwable the player picked from their own seat and has yet to aim. */
  private aimingItem: ThrowableDef | null = null;
  /** When each throwable the player threw is ready again (epoch ms), from `item-thrown`. */
  private throwReadyAt = new Map<string, number>();
  private plateWidth = 140;

  // Showdown presentation: stages cycle one winning hand at a time.
  private showdownStages: ShowdownStage[] = [];
  private showdownStageIndex = 0;
  private showdownTimer: Phaser.Time.TimerEvent | null = null;
  /** Identity guard: the potResults object currently being presented, or null. */
  private presentedPotResults: PotResult[] | null = null;

  constructor() {
    super({ key: 'PokerTableScene' });
  }

  init(data: { bridge: PhaserBridgeService }): void {
    this.bridge = data.bridge;
  }

  create(): void {
    ensureTextures(this);
    this.tableFelt = new TableFelt(this);

    // A pool of lamp light that glides to whoever is on the clock.
    this.spotlight = this.add.image(0, 0, TEX.glow)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(PALETTE.lamp)
      .setAlpha(0)
      .setDepth(1);

    for (let i = 0; i < MAX_SEATS; i++) {
      const seat = new SeatDisplay(this, 0, 0);
      seat.setDepth(5);
      this.seats.push(seat);
      const chip = new BetChip(this, 0, 0);
      chip.setDepth(4);
      this.betChips.push(chip);
      this.callouts.push(new ActionCallout(this).setDepth(8));
      this.lastSeenActionSeq.push(-1);
    }

    this.communityCards = new CommunityCards(this, 0, 0).setDepth(2);
    this.potDisplay = new PotDisplay(this, 0, 0).setDepth(3);
    this.winnerBanner = new WinnerBanner(this, 0, 0).setDepth(10);
    this.dealerButton = new DealerButton(this);
    // Above seats (depth 5-6) and bet chips (depth 4) — the dealer marker is
    // always drawn on top so it can sit beside the bet without being occluded.
    this.dealerButton.setDepth(7);

    this.sparks = this.add.particles(0, 0, TEX.spark, {
      speed: { min: 90, max: 380 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 450, max: 1100 },
      scale: { start: 0.55, end: 0 },
      alpha: { start: 1, end: 0 },
      gravityY: 220,
      tint: [PALETTE.brass, PALETTE.brassBright, PALETTE.ivory],
      blendMode: Phaser.BlendModes.ADD,
      emitting: false,
    }).setDepth(11);
    this.confetti = this.add.particles(0, 0, TEX.confetti, {
      speedX: { min: -70, max: 70 },
      speedY: { min: 120, max: 300 },
      gravityY: 140,
      lifespan: 3400,
      rotate: { start: 0, end: 540 },
      scale: { min: 0.8, max: 1.6 },
      tint: [PALETTE.brass, PALETTE.brassBright, PALETTE.ivory, 0xc8102e, 0x2456a6],
      emitting: false,
    }).setDepth(11);

    this.anticsMenu = new AnticsMenu(this);
    this.anticsLayer = new AnticsLayer(this);

    this.layoutAll(this.scale.width, this.scale.height);

    this.scale.on('resize', (gameSize: Phaser.Structs.Size) => {
      // The menu and the aiming marks are laid out for the old size: drop them.
      this.anticsMenu.close();
      this.stopAiming();
      this.layoutAll(gameSize.width, gameSize.height);
      this.renderState();
    });

    // Taps: the emote and throwable menu, then the player's own cards (to show them once
    // the hand is over), then a seat's nameplate (to open the menu).
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => this.handleTap(pointer.x, pointer.y));
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const over = this.isTappable(pointer.x, pointer.y);
      if (over === this.showCursorOn) return;
      this.showCursorOn = over;
      this.input.setDefaultCursor(over ? 'pointer' : 'default');
    });

    // Know who is looking before the first draw, so their own cards never
    // start face down and flip.
    this.currentPlayers = this.bridge.players$.value;
    this.currentUserId = this.bridge.currentUserId$.value;

    this.subscriptions.push(
      this.bridge.tableState$.subscribe((state) => {
        this.handleTableStateChange(state);
      }),
      this.bridge.players$.subscribe((players) => {
        this.currentPlayers = players;
        this.renderState();
      }),
      this.bridge.currentUserId$.subscribe((userId) => {
        this.currentUserId = userId;
        this.renderState();
      }),
      this.bridge.pictures$.subscribe((pictures) => this.syncAvatars(pictures)),
      // Dollars / big blinds / both: redraw every amount when the player changes it.
      this.bridge.amountDisplay$.subscribe(() => this.renderState()),
      this.bridge.anticsEnabled$.subscribe((enabled) => {
        this.anticsEnabled = enabled;
        if (!enabled) {
          this.anticsMenu.close();
          this.stopAiming();
          this.anticsLayer.clear();
        }
      }),
      this.bridge.antics$.subscribe((event) => this.playAntic(event)),
    );
  }

  override update(): void {
    this.tickTimer();
    if (this.anticsMenu.isOpen) this.anticsMenu.showCooldowns((id) => this.throwCooldown(id));
  }

  // --- Emotes and throwables ----------------------------------------------------

  private handleTap(x: number, y: number): void {
    if (this.anticsMenu.isOpen) {
      this.pickFromMenu(this.anticsMenu.optionAt(x, y));
      return;
    }
    if (this.aimingItem) {
      // A tap on another player throws; a tap anywhere else calls it off.
      const item = this.aimingItem;
      const seatIdx = this.anticSeatAt(x, y);
      this.stopAiming();
      const targetUserId = seatIdx != null && seatIdx !== this.localSeatIdx ? this.seatUserIds[seatIdx] : null;
      if (targetUserId) this.bridge.requestThrow(item.id, targetUserId);
      return;
    }
    const cards = this.showTargetAt(x, y);
    if (cards) {
      this.bridge.requestShowCards(cards);
      return;
    }
    const seatIdx = this.anticSeatAt(x, y);
    if (seatIdx != null) this.openAnticsMenu(seatIdx);
  }

  /** A tap in the open menu: an emote plays, a throwable is thrown or aimed, anything else closes it. */
  private pickFromMenu(option: AnticOption | null): void {
    if (!option) {
      this.anticsMenu.close();
      return;
    }
    if (option.kind === 'emote') {
      this.anticsMenu.close();
      this.bridge.requestEmote(option.id);
      return;
    }
    if (this.throwCooldown(option.id) > 0) return; // still cooling down: leave the menu open
    const targetUserId = this.anticsMenu.targetUserId;
    this.anticsMenu.close();
    if (targetUserId) {
      this.bridge.requestThrow(option.id, targetUserId);
    } else {
      this.startAiming(option.id);
    }
  }

  /**
   * Open the menu on a seat, fanned towards the middle of the table. On the player's own
   * seat it offers emotes and, with someone to throw at, throwables (the target is picked
   * next). On another player's seat it offers throwables only, aimed at that player.
   */
  private openAnticsMenu(seatIdx: number): void {
    const plate = this.seats[seatIdx].getPlateRect();
    const own = seatIdx === this.localSeatIdx;
    const emotes: AnticOption[] = EMOTES.map((e) => ({ kind: 'emote', id: e.id, label: e.label }));
    const throwables: AnticOption[] = THROWABLES.map((t) => ({ kind: 'throwable', id: t.id, label: t.label }));
    const buttonSize = Math.max(40, Math.round(this.plateWidth * 0.34));
    this.anticsMenu.open({
      origin: { x: plate.x, y: plate.y },
      facing: Math.atan2(this.cy - plate.y, this.cx - plate.x),
      buttonSize,
      minRadius: plate.width / 2 + buttonSize * 0.7,
      rings: own ? [emotes, this.otherPlayerSeats().length > 0 ? throwables : []] : [throwables],
      targetUserId: own ? null : this.seatUserIds[seatIdx],
    });
    this.anticsMenu.showCooldowns((id) => this.throwCooldown(id));
  }

  private startAiming(throwableId: string): void {
    const item = findThrowable(throwableId);
    const targets = this.otherPlayerSeats();
    if (!item || targets.length === 0 || this.localSeatIdx == null) return;
    this.aimingItem = item;
    // The hint sits between the player's seat and the middle of the table.
    const plate = this.seats[this.localSeatIdx].getPlateRect();
    const hintAt = {
      x: plate.x + (this.cx - plate.x) * 0.45,
      y: plate.y + (this.cy - plate.y) * 0.45,
    };
    this.anticsLayer.showAim(targets, hintAt, `Tap a player to throw the ${item.label.toLowerCase()}`);
  }

  private stopAiming(): void {
    this.aimingItem = null;
    this.anticsLayer?.clearAim();
  }

  /** The seats of every other player at the table: who the local player can throw at. */
  private otherPlayerSeats(): SeatDisplay[] {
    return this.seats.filter((_, idx) => idx !== this.localSeatIdx && this.seatUserIds[idx] != null);
  }

  /**
   * The seat whose nameplate is under a scene point, when tapping it does something: the
   * player is seated here and has not hidden emotes and throwables. Null otherwise.
   */
  private anticSeatAt(x: number, y: number): number | null {
    if (!this.anticsEnabled || this.localSeatIdx == null) return null;
    for (let idx = 0; idx < this.seats.length; idx++) {
      if (this.seatUserIds[idx] != null && this.seats[idx].plateContains(x, y)) return idx;
    }
    return null;
  }

  /** Would a tap here do anything? Drives the pointer cursor. */
  private isTappable(x: number, y: number): boolean {
    if (this.anticsMenu.isOpen) return this.anticsMenu.optionAt(x, y) != null;
    const seatIdx = this.anticSeatAt(x, y);
    if (this.aimingItem) return seatIdx != null && seatIdx !== this.localSeatIdx;
    return this.showTargetAt(x, y) != null || seatIdx != null;
  }

  /** Seconds until the local player may throw this item again. */
  private throwCooldown(throwableId: string): number {
    return cooldownSecondsLeft(this.throwReadyAt.get(throwableId), Date.now());
  }

  /** An emote or a thrown item arrived from the server: animate it. */
  private playAntic(event: AnticEvent): void {
    if (event.eventType === 'item-thrown' && event.userId === this.currentUserId) {
      this.throwReadyAt.set(event.item, Date.now() + event.cooldownSeconds * 1000);
    }
    if (!this.anticsEnabled) return;
    const seat = this.occupiedSeat(event.seatPosition);
    if (!seat) return;
    if (event.eventType === 'player-emoted') {
      // A name this client has no entry for (a newer server) is ignored.
      const emote = findEmote(event.emote);
      if (emote) this.anticsLayer.playEmote(seat, emote);
      return;
    }
    const item = findThrowable(event.item);
    const target = this.occupiedSeat(event.targetSeatPosition);
    if (item && target) this.anticsLayer.playThrow(seat, target, item);
  }

  private occupiedSeat(position: number): SeatDisplay | null {
    const seat = position >= 1 && position <= MAX_SEATS ? this.seats[position - 1] : undefined;
    return seat?.occupied ? seat : null;
  }

  /** Push the current clock reading into the seat on the clock. */
  private tickTimer(): void {
    const pos = this.currentTableState?.actionPosition;
    if (pos == null || pos < 1 || pos > MAX_SEATS) return;
    if (this.timerDeadlineMs == null) {
      this.seats[pos - 1].setTimer(1, 'calm', '');
      return;
    }
    const remainingMs = Math.max(0, this.timerDeadlineMs - Date.now());
    const frac = this.timerTotalMs > 0 ? remainingMs / this.timerTotalMs : 0;
    this.seats[pos - 1].setTimer(frac, timerLevel(frac, remainingMs / 1000), secondsLabel(remainingMs));
  }

  private handleTableStateChange(state: TableState | null): void {
    const prev = this.currentTableState;
    this.currentTableState = state;

    if (state?.actionDeadline) {
      const deadlineMs = Date.parse(state.actionDeadline);
      if (deadlineMs > Date.now()) {
        const justObserved = deadlineMs - Date.now();
        if (this.timerDeadlineMs !== deadlineMs) {
          this.timerTotalMs = Math.max(1000, justObserved);
        }
        this.timerDeadlineMs = deadlineMs;
      } else {
        this.timerDeadlineMs = null;
      }
    } else {
      this.timerDeadlineMs = null;
    }
    this.tickTimer();

    this.queueHoleCardDeals(prev, state);
    this.updateShowdownPresentation(state);
    this.renderState();
  }

  /**
   * Seats that had no cards on the previous update and have them now are being
   * dealt in: fly their cards out from the middle of the table, one seat after
   * another. Skipped on the first state we see (joining mid-hand deals nothing).
   */
  private queueHoleCardDeals(prev: TableState | null, next: TableState | null): void {
    if (!prev || !next || prev.tableId !== next.tableId || this.reducedMotion) return;
    let order = 0;
    for (let pos = 1; pos <= MAX_SEATS; pos++) {
      const had = (prev.seatCards.get(pos)?.length ?? 0) > 0 && prev.handNumber === next.handNumber;
      const has = (next.seatCards.get(pos)?.length ?? 0) > 0;
      if (has && !had) {
        const seatPos = this.seatPositions[pos - 1];
        this.seats[pos - 1].queueDeal({
          delayMs: order * DEAL_STAGGER_MS,
          fromDx: this.cx - seatPos.x,
          fromDy: this.cy - seatPos.y,
        });
        order++;
      }
    }
  }

  /**
   * Start the showdown sequence when potResults first appears, and abort it the
   * moment they clear (which happens on the next hand-started). Uses object
   * identity so unrelated state updates within the same showdown don't re-trigger.
   */
  private updateShowdownPresentation(state: TableState | null): void {
    const potResults = state?.potResults ?? null;
    if (potResults && potResults !== this.presentedPotResults) {
      this.presentedPotResults = potResults;
      this.startShowdown(potResults);
    } else if (!potResults && this.presentedPotResults) {
      this.presentedPotResults = null;
      this.abortShowdown();
    }
  }

  private layoutAll(width: number, height: number): void {
    // Everything is sized from one unit: the canvas width, or less when the
    // canvas is too short for a table that wide.
    const u = Math.min(width, height * 1.8);
    this.unit = u;
    this.cx = width / 2;
    this.cy = height / 2;
    this.tableRx = u * 0.33;
    this.tableRy = this.tableRx / 2.05;

    this.tableFelt.drawRoom(width, height);
    const railWidth = Math.max(10, u * 0.016);
    this.tableFelt.draw(this.cx, this.cy, this.tableRx, this.tableRy, railWidth);

    const seatRx = this.tableRx * 1.2;
    const seatRy = this.tableRy * 1.3;
    this.seatPositions = getAllSeatPositions(this.cx, this.cy, seatRx, seatRy);

    this.anticsLayer.setUnit(u);
    this.plateWidth = Math.max(104, u * 0.125);
    const seatSizing = {
      plateWidth: this.plateWidth,
      plateHeight: Math.max(34, u * 0.04),
      nameSize: Math.max(10, Math.round(u * 0.0105)),
      stackSize: Math.max(10, Math.round(u * 0.0105)),
      holeWidth: Math.max(30, u * 0.04),
      emptySize: Math.max(20, u * 0.02),
      timerHeight: Math.max(4, Math.round(u * 0.004)),
    };

    const betFontSize = Math.max(9, Math.round(u * 0.0095));
    const betChipWidth = Math.max(16, u * 0.021);
    this.flyingChipWidth = betChipWidth;
    const calloutSize = Math.max(11, Math.round(u * 0.0125));

    for (let i = 0; i < MAX_SEATS; i++) {
      this.seats[i].setPosition(this.seatPositions[i].x, this.seatPositions[i].y);
      this.seats[i].applySizing(seatSizing);
      this.seats[i].setTableCentre(this.cx, this.cy);
      const dx = this.cx - this.seatPositions[i].x;
      const dy = this.cy - this.seatPositions[i].y;
      this.betChips[i].setHome(
        this.seatPositions[i].x + dx * BET_LINE_T,
        this.seatPositions[i].y + dy * BET_LINE_T
      );
      this.betChips[i].resize(betFontSize, betChipWidth);
      this.callouts[i].resize(calloutSize);
    }

    this.spotlight.setDisplaySize(seatSizing.plateWidth * 3.4, seatSizing.plateWidth * 2.6);
    if (this.spotlightSeat != null) {
      const p = this.seatPositions[this.spotlightSeat - 1];
      this.tweens.killTweensOf(this.spotlight);
      this.spotlight.setPosition(p.x, p.y);
    }

    const communityCardWidth = Math.max(36, u * 0.052);
    this.communityCards.setPosition(this.cx, this.cy - this.tableRy * 0.2);
    this.communityCards.resize(communityCardWidth);

    this.potDisplay.setPosition(this.cx, this.cy + this.tableRy * 0.38);
    const chipSize = Math.max(16, u * 0.023);
    const labelSize = Math.max(9, Math.round(u * 0.009));
    const amountSize = Math.max(14, Math.round(u * 0.017));
    this.potDisplay.resize(chipSize, labelSize, amountSize);

    this.dealerButtonRadius = Math.max(9, u * 0.0095);
    this.dealerButton.resize(this.dealerButtonRadius);

    this.winnerBanner.setPosition(this.cx, this.cy + this.tableRy * 0.5);
    this.winnerBanner.resize(Math.max(16, Math.round(u * 0.019)));
  }

  private renderState(): void {
    const ts = this.currentTableState;
    const players = this.currentPlayers;
    setChipFormat(this.bridge.amountDisplay$.value, ts?.bigBlindAmount ?? 0);

    if (!ts) {
      this.resetActionCallouts();
      this.abortShowdown();
      this.renderedHandNumber = null;
      this.localSeatIdx = null;
      this.seatUserIds = [];
      this.anticsMenu.close();
      this.stopAiming();
      for (const seat of this.seats) seat.updateSeat(null);
      for (const chip of this.betChips) chip.setAmount(0, 0);
      this.communityCards.updateCards([]);
      this.potDisplay.updatePots([]);
      this.dealerButton.hide();
      this.moveSpotlight(null);
      return;
    }

    // Within a hand, changes are things happening at the table and get animated.
    // Across hands (or on the first draw) the table is simply redrawn.
    const sameHand = this.renderedHandNumber === ts.handNumber;
    if (!sameHand) this.resetActionCallouts();
    this.renderedHandNumber = ts.handNumber;
    const animate = sameHand && !this.reducedMotion;

    const seatPlayerMap = new Map<number, PlayerState>();
    for (const p of players) {
      if (p.seatPosition != null) seatPlayerMap.set(p.seatPosition, p);
    }

    const potX = this.potDisplay.x;
    const potY = this.potDisplay.y;
    let chipsCollected = false;
    this.localSeatIdx = null;
    this.seatUserIds = Array.from({ length: MAX_SEATS }, (_, idx) => seatPlayerMap.get(idx + 1)?.userId ?? null);

    for (let pos = 1; pos <= MAX_SEATS; pos++) {
      const idx = pos - 1;
      const player = seatPlayerMap.get(pos);
      const rawCards = ts.seatCards.get(pos) ?? null;
      const isActive = ts.actionPosition === pos;
      const summary = ts.seatSummaries.get(pos);
      const isFolded = summary?.status === 'FOLDED';
      const seatPos = this.seatPositions[idx];

      // Bets: new chips slide out from the seat; when the round ends they are
      // pulled into the pot.
      const betChip = this.betChips[idx];
      const previousBet = betChip.currentAmount;
      const bet = summary?.currentBetAmount ?? 0;
      betChip.setAmount(bet, ts.bigBlindAmount);
      if (animate && bet > previousBet) {
        betChip.slideInFrom(seatPos.x, seatPos.y);
      } else if (animate && bet === 0 && previousBet > 0 && !ts.potResults) {
        const from = this.betHome(idx);
        this.flyChips(from.x, from.y, potX, potY, previousBet, ts.bigBlindAmount, 3, 0);
        chipsCollected = true;
      }

      if (player) {
        const isLocalUser = player.userId === this.currentUserId;
        if (isLocalUser) this.localSeatIdx = idx;
        // SeatCard.showCard says the card is face up for the whole table; the local
        // user always sees their own hole cards face up regardless.
        const cards = rawCards && isLocalUser
          ? rawCards.map((c) => ({ ...c, showCard: true }))
          : rawCards;
        this.seats[idx].updateSeat({
          name: isLocalUser ? 'You' : player.away ? `${player.displayName} (away)` : player.displayName,
          chipCount: player.chipCount,
          cards,
          isActive,
          isFolded,
          isLocalUser,
          avatarKey: this.avatarKeys.get(player.userId) ?? null,
          tabled: (rawCards ?? []).map((c) => c.showCard),
          canShow: isLocalUser && canShowCards(ts.phase, rawCards),
        });
      } else {
        this.seats[idx].updateSeat(null);
      }

      // Announce each action once, on a placard over the player's cards.
      const badgeState = computeBadgeState(pos, ts);
      if (
        player &&
        badgeState.kind !== 'none' &&
        this.lastSeenActionSeq[idx] !== badgeState.actionSeq
      ) {
        this.lastSeenActionSeq[idx] = badgeState.actionSeq;
        this.announceAction(idx, badgeState.line1, badgeTextColor(badgeState.kind), badgeState.kind === 'all-in');
      }
    }

    // The player left their seat while picking: there is nothing to send from any more.
    if (this.localSeatIdx == null) {
      this.anticsMenu.close();
      this.stopAiming();
    }

    if (chipsCollected) {
      this.time.delayedCall(CHIP_FLIGHT_MS, () => this.potDisplay.bump());
    }

    this.communityCards.updateCards(ts.communityCards, animate);
    this.potDisplay.updatePots(ts.pots, ts.bigBlindAmount);

    const actionPos = ts.actionPosition;
    const onClock = actionPos != null && actionPos >= 1 && actionPos <= MAX_SEATS && seatPlayerMap.has(actionPos);
    this.moveSpotlight(onClock ? actionPos : null);

    if (ts.dealerPosition != null && ts.dealerPosition >= 1 && ts.dealerPosition <= MAX_SEATS) {
      const dealerIdx = ts.dealerPosition - 1;
      const seatPos = this.seatPositions[dealerIdx];
      const dx = this.cx - seatPos.x;
      const dy = this.cy - seatPos.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0) {
        // Anchor on the bet line, then step sideways along the table edge so the
        // button sits beside the player's bet rather than on top of it.
        const anchor = this.betHome(dealerIdx);
        const sideX = -dy / dist;
        const sideY = dx / dist;
        const clearance = Math.max(this.unit * 0.022, this.dealerButtonRadius * 2) + this.dealerButtonRadius + 6;
        this.dealerButton.show(anchor.x + sideX * clearance, anchor.y + sideY * clearance);
      }
    } else {
      this.dealerButton.hide();
    }
  }

  /** What a tap here would show: see {@link SeatDisplay.showTargetAt}. */
  private showTargetAt(x: number, y: number): number[] | null {
    return this.localSeatIdx != null ? this.seats[this.localSeatIdx].showTargetAt(x, y) : null;
  }

  private betHome(seatIdx: number): { x: number; y: number } {
    const p = this.seatPositions[seatIdx];
    return {
      x: p.x + (this.cx - p.x) * BET_LINE_T,
      y: p.y + (this.cy - p.y) * BET_LINE_T,
    };
  }

  /** Glide the turn spotlight to a seat, or fade it out when nobody is on the clock. */
  private moveSpotlight(seat: number | null): void {
    if (seat === this.spotlightSeat) return;
    const wasOff = this.spotlightSeat == null;
    this.spotlightSeat = seat;
    this.tweens.killTweensOf(this.spotlight);
    if (seat == null) {
      this.tweens.add({ targets: this.spotlight, alpha: 0, duration: 250 });
      return;
    }
    const p = this.seatPositions[seat - 1];
    if (wasOff || this.reducedMotion) {
      this.spotlight.setPosition(p.x, p.y);
      this.tweens.add({ targets: this.spotlight, alpha: 0.5, duration: 250 });
    } else {
      this.tweens.add({
        targets: this.spotlight,
        x: p.x,
        y: p.y,
        alpha: 0.5,
        duration: 380,
        ease: 'Cubic.easeInOut',
      });
    }
  }

  private announceAction(seatIdx: number, text: string, color: string, allIn: boolean): void {
    const at = this.seats[seatIdx].getCardsCentre();
    const y = Math.max(this.unit * 0.02, at.y - this.unit * 0.012);
    this.callouts[seatIdx].show(at.x, y, text, color, allIn);
    if (allIn && !this.reducedMotion) {
      this.cameras.main.shake(240, 0.005);
      this.sparks.explode(28, at.x, at.y);
    }
  }

  /**
   * Send a handful of chips from one point to another. They are purely
   * decorative copies: the real amounts are drawn by the bet and pot displays.
   */
  private flyChips(
    fromX: number, fromY: number, toX: number, toY: number,
    amountCents: number, bigBlindCents: number, count: number, spread: number,
    onArrive?: () => void,
  ): void {
    const colors = chipStackFor(amountCents, bigBlindCents, count);
    const chipH = this.flyingChipWidth * (CHIP_TEX_H / CHIP_TEX_W);
    for (let i = 0; i < count; i++) {
      const color = colors[Math.min(i, colors.length - 1)] ?? 'red';
      const img = this.add.image(
        fromX + (Math.random() - 0.5) * spread,
        fromY + (Math.random() - 0.5) * spread * 0.5,
        TEX.chip(color),
      ).setDisplaySize(this.flyingChipWidth, chipH).setDepth(9).setAlpha(0);
      const last = i === count - 1;
      this.tweens.add({
        targets: img,
        x: toX + (Math.random() - 0.5) * spread * 0.3,
        y: toY + (Math.random() - 0.5) * spread * 0.2,
        alpha: { from: 1, to: 1 },
        delay: i * 45,
        duration: CHIP_FLIGHT_MS,
        ease: 'Cubic.easeInOut',
        onComplete: () => {
          img.destroy();
          if (last && onArrive) onArrive();
        },
      });
    }
  }

  private startShowdown(potResults: PotResult[]): void {
    this.abortShowdown();
    this.showdownStages = buildShowdownStages(potResults);
    this.showdownStageIndex = 0;
    if (this.showdownStages.length === 0) return;
    this.presentStage(0);
    this.scheduleNextStage();
  }

  private scheduleNextStage(): void {
    this.showdownTimer = this.time.delayedCall(SHOWDOWN_STAGE_MS, () => {
      this.showdownStageIndex++;
      if (this.showdownStageIndex < this.showdownStages.length) {
        this.presentStage(this.showdownStageIndex);
        this.scheduleNextStage();
      } else {
        this.fadeOutShowdown();
      }
    });
  }

  private presentStage(index: number): void {
    const ts = this.currentTableState;
    if (!ts) return;
    const stage = this.showdownStages[index];
    if (!stage) return;

    const isLocalUser = stage.userId === this.currentUserId;
    this.winnerBanner.show({
      caption: stageCaption(stage),
      headline: stageHeadline(this.displayNameForSeat(stage.userId), isLocalUser),
      amountCents: stage.amount,
      detail: formatStageLine2(stage),
    });
    this.potDisplay.setSuppressed(true);
    this.moveSpotlight(null);

    // Reset any prior stage's highlights before applying this one.
    this.clearShowdownHighlights();

    const hasSeat = stage.seatPosition >= 1 && stage.seatPosition <= MAX_SEATS;
    for (let pos = 1; pos <= MAX_SEATS; pos++) {
      this.seats[pos - 1].setShowdownDim(pos !== stage.seatPosition);
    }
    if (hasSeat) {
      this.seats[stage.seatPosition - 1].setWinnerHighlight(true);
      this.payOut(stage, isLocalUser);
    }

    // A fold-win has no cards to highlight: banner, chips and seat glow only.
    if (stage.winningCards.length === 0) return;

    const targets = matchWinningCards(
      stage.winningCards,
      ts.communityCards,
      ts.seatCards.get(stage.seatPosition) ?? null,
    );

    this.communityCards.applyShowdownHighlight(targets.communityIndices);
    for (let pos = 1; pos <= MAX_SEATS; pos++) {
      // Winning hole cards glow. Other hands that are face up stay readable (their seat
      // is dimmed a little instead); face-down ones dim for contrast.
      const faceUp = (ts.seatCards.get(pos) ?? []).some((c) => c.showCard);
      this.seats[pos - 1].applyShowdownHighlight(
        pos === stage.seatPosition ? targets.holeSeatCardIndices : faceUp ? null : [],
      );
    }
  }

  /** The pot goes to the winner: chips cross the table, then the seat celebrates. */
  private payOut(stage: ShowdownStage, isLocalUser: boolean): void {
    const seat = this.seats[stage.seatPosition - 1];
    const stageIndex = this.showdownStageIndex;
    const celebrate = (): void => {
      // The hand may have moved on while the chips were in the air.
      if (this.showdownStages[stageIndex] !== stage) return;
      const at = seat.getCardsCentre();
      // Start above the hole cards so the winning hand stays readable.
      this.floatWinnings(at.x, Math.max(this.unit * 0.03, at.y - this.unit * 0.05), stage.amount);
      if (!this.reducedMotion) this.sparks.explode(isLocalUser ? 70 : 40, at.x, at.y);
    };
    if (this.reducedMotion) {
      celebrate();
      return;
    }
    const bigBlind = this.currentTableState?.bigBlindAmount ?? 0;
    this.flyChips(
      this.potDisplay.x, this.potDisplay.y, seat.x, seat.y,
      stage.amount, bigBlind, PAYOUT_CHIPS, this.unit * 0.05, celebrate,
    );
    this.sparks.explode(30, this.winnerBanner.x, this.winnerBanner.y);
    if (isLocalUser) this.rainConfetti();
  }

  /** "+$12.50" rising off the winner's seat. */
  private floatWinnings(x: number, y: number, amountCents: number): void {
    const text = this.add.text(x, y, `+${formatChips(amountCents)}`, {
      fontFamily: DISPLAY_FONT,
      fontSize: `${Math.max(16, Math.round(this.unit * 0.022))}px`,
      color: PALETTE_CSS.brassBright,
      stroke: PALETTE_CSS.ink,
      strokeThickness: 5,
    }).setOrigin(0.5).setDepth(12);
    if (this.reducedMotion) {
      this.time.delayedCall(1800, () => text.destroy());
      return;
    }
    text.setScale(0.5);
    this.tweens.add({ targets: text, scale: 1, duration: 220, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: text,
      y: y - this.unit * 0.05,
      alpha: { from: 1, to: 0 },
      delay: 900,
      duration: 900,
      ease: 'Quad.easeIn',
      onComplete: () => text.destroy(),
    });
  }

  /** Confetti from the ceiling: only when the person at this screen wins. */
  private rainConfetti(): void {
    const width = this.scale.width;
    for (let i = 0; i < 110; i++) {
      this.confetti.emitParticleAt(Math.random() * width, -10 - Math.random() * 160, 1);
    }
  }

  private fadeOutShowdown(): void {
    this.showdownTimer = null;
    this.showdownStages = [];
    this.winnerBanner.fadeOut();
    this.clearShowdownHighlights();
  }

  private abortShowdown(): void {
    if (this.showdownTimer) {
      this.showdownTimer.remove(false);
      this.showdownTimer = null;
    }
    this.showdownStages = [];
    this.showdownStageIndex = 0;
    this.winnerBanner.hide();
    this.potDisplay.setSuppressed(false);
    this.clearShowdownHighlights();
  }

  private clearShowdownHighlights(): void {
    this.communityCards.applyShowdownHighlight(null);
    for (const seat of this.seats) {
      seat.applyShowdownHighlight(null);
      seat.setWinnerHighlight(false);
      seat.setShowdownDim(false);
    }
  }

  private displayNameForSeat(userId: string): string {
    const player = this.currentPlayers.find((p) => p.userId === userId);
    return player?.displayName ?? userId;
  }

  /** Bring the avatar textures in line with the players' current pictures. */
  private syncAvatars(pictures: ReadonlyMap<string, string>): void {
    let removed = false;
    for (const userId of [...this.avatarUrls.keys()]) {
      if (pictures.has(userId)) continue;
      this.avatarUrls.delete(userId);
      removed = this.dropAvatarTexture(userId) || removed;
    }
    if (removed) this.renderState();

    for (const [userId, url] of pictures) {
      if (this.avatarUrls.get(userId) === url) continue;
      this.avatarUrls.set(userId, url);
      this.loadAvatar(userId, url);
    }
  }

  private loadAvatar(userId: string, url: string): void {
    const image = new Image();
    image.onload = () => {
      // The picture changed again, or the table went away, while this one loaded.
      if (this.avatarUrls.get(userId) !== url || !this.sys.isActive()) return;
      const canvas = circularAvatarCanvas(image);
      if (!canvas) return;
      const key = avatarTextureKey(userId, ++this.avatarVersion);
      this.textures.addCanvas(key, canvas);
      const previous = this.avatarKeys.get(userId);
      this.avatarKeys.set(userId, key);
      this.renderState();
      // Only once the seat has moved to the new texture is the old one safe to free.
      if (previous && this.textures.exists(previous)) this.textures.remove(previous);
    };
    image.src = url;
  }

  /** Forget a player's avatar texture. True when there was one. */
  private dropAvatarTexture(userId: string): boolean {
    const key = this.avatarKeys.get(userId);
    if (!key) return false;
    this.avatarKeys.delete(userId);
    // Seats still point at the texture until the next render; free it after that.
    this.time.delayedCall(0, () => {
      if (this.textures.exists(key)) this.textures.remove(key);
    });
    return true;
  }

  shutdown(): void {
    this.anticsMenu.close();
    this.aimingItem = null;
    this.anticsLayer.clear();
    this.abortShowdown();
    this.input.setDefaultCursor('default');
    this.avatarUrls.clear();
    this.avatarKeys.clear();
    this.presentedPotResults = null;
    this.resetActionCallouts();
    for (const sub of this.subscriptions) sub.unsubscribe();
    this.subscriptions = [];
  }

  private resetActionCallouts(): void {
    for (let i = 0; i < this.callouts.length; i++) {
      this.callouts[i].hide();
      this.lastSeenActionSeq[i] = -1;
    }
  }
}
