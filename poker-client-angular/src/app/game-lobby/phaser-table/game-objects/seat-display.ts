import Phaser from 'phaser';
import { CardSprite } from './card-sprite';
import { SeatCard } from '../../../game/game-models';
import { TEX } from '../textures';
import { DISPLAY_FONT, PALETTE, PALETTE_CSS, UI_FONT, formatChips, prefersReducedMotion } from '../table-theme';
import { TimerLevel, timerColor } from '../utils/timer-style';

const PLATE_ALPHA = 0.94;
const PLATE_FOLDED_ALPHA = 0.5;
const FOLDED_SEAT_ALPHA = 0.55;
const BORDER_IDLE_ALPHA = 0.28;
const AVATAR_BG = 0x4a2f1b;
const AVATAR_ACTIVE_BG = 0x1d120b;
const NAME_COLOR = PALETTE_CSS.ivory;
const STACK_COLOR = PALETTE_CSS.brass;
const FOLDED_TEXT_COLOR = 'rgba(246,239,224,0.55)';

const EMPTY_COLOR = 0xffffff;
const EMPTY_ALPHA = 0.14;

const ACTIVE_SCALE = 1.1;
const WINNER_SCALE = 1.14;
const CARD_FAN_DEG = 5;
/** Share of the hole cards' height that shows above the nameplate. */
const CARD_REVEAL = 0.74;
/** How far (in card heights) the local player's card rises once they have shown it. */
const TABLED_LIFT = 0.16;
const SHOWDOWN_DIM_ALPHA = 0.5;
/** A seat with cards face up is dimmed less, so the hand stays readable. */
const SHOWDOWN_DIM_SHOWN_ALPHA = 0.82;

export interface SeatSizing {
  plateWidth: number;
  plateHeight: number;
  nameSize: number;
  stackSize: number;
  holeWidth: number;
  emptySize: number;
  timerHeight: number;
}

export interface SeatView {
  name: string;
  chipCount: number | null;
  cards: SeatCard[] | null;
  isActive: boolean;
  isFolded: boolean;
  /** This seat belongs to the person looking at the screen. */
  isLocalUser: boolean;
  /** Texture of the player's profile picture, or null to show their initial. */
  avatarKey: string | null;
  /** Per hole card: has it been turned face up for the whole table? */
  tabled: boolean[];
  /** The local player may still show cards: draw the "Show cards?" prompt. */
  canShow: boolean;
}

/** How to deal this seat's hole cards in: after `delayMs`, from an offset relative to the seat. */
export interface SeatDeal {
  delayMs: number;
  fromDx: number;
  fromDy: number;
}

/**
 * One seat: hole cards fanned behind a nameplate with the player's avatar, name
 * and stack. The seat on the clock grows, glows and shows a countdown; the seat
 * that won the hand does the same in a bigger way.
 */
export class SeatDisplay extends Phaser.GameObjects.Container {
  private glow: Phaser.GameObjects.Image;
  private card1: CardSprite;
  private card2: CardSprite;
  private plate: Phaser.GameObjects.Graphics;
  private timer: Phaser.GameObjects.Graphics;
  private avatar: Phaser.GameObjects.Graphics;
  private avatarImage: Phaser.GameObjects.Image;
  private avatarText: Phaser.GameObjects.Text;
  private nameText: Phaser.GameObjects.Text;
  private stackText: Phaser.GameObjects.Text;
  private turnTag: Phaser.GameObjects.Container;
  private turnTagBg: Phaser.GameObjects.Graphics;
  private turnTagText: Phaser.GameObjects.Text;
  private showTag: Phaser.GameObjects.Container;
  private showTagBg: Phaser.GameObjects.Graphics;
  private showTagText: Phaser.GameObjects.Text;
  private showTagTween: Phaser.Tweens.Tween | null = null;
  /** The prompt's rectangle in this container's coordinates, while it is on screen. */
  private showTagBounds: Phaser.Geom.Rectangle | null = null;

  private emptyRing: Phaser.GameObjects.Graphics;
  private emptyPlus: Phaser.GameObjects.Text;

  private view: SeatView | null = null;
  private winner = false;
  private showdownDim = false;
  private pendingDeal: SeatDeal | null = null;
  private tableCentre = { x: 0, y: 0 };

  private timerFrac = 1;
  private timerLevel: TimerLevel = 'calm';
  private timerSeconds = '';

  /** 'idle' | 'active' | 'winner': which emphasis tweens are currently running. */
  private emphasis: 'idle' | 'active' | 'winner' = 'idle';
  private glowTween: Phaser.Tweens.Tween | null = null;
  private turnTagTween: Phaser.Tweens.Tween | null = null;
  private readonly reducedMotion = prefersReducedMotion();

  private sizing: SeatSizing = {
    plateWidth: 140, plateHeight: 46,
    nameSize: 12, stackSize: 12,
    holeWidth: 44, emptySize: 28,
    timerHeight: 5,
  };

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);
    scene.add.existing(this);

    this.glow = new Phaser.GameObjects.Image(scene, 0, 0, TEX.glow)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setVisible(false);
    this.add(this.glow);

    this.card1 = new CardSprite(scene, 0, 0);
    this.add(this.card1);
    this.card2 = new CardSprite(scene, 0, 0);
    this.add(this.card2);

    this.plate = new Phaser.GameObjects.Graphics(scene);
    this.add(this.plate);

    this.timer = new Phaser.GameObjects.Graphics(scene);
    this.add(this.timer);

    this.avatar = new Phaser.GameObjects.Graphics(scene);
    this.add(this.avatar);

    this.avatarImage = new Phaser.GameObjects.Image(scene, 0, 0, TEX.glow).setVisible(false);
    this.add(this.avatarImage);

    this.avatarText = new Phaser.GameObjects.Text(scene, 0, 0, '', {
      fontFamily: DISPLAY_FONT,
      fontSize: '14px',
      color: PALETTE_CSS.ivory,
    }).setOrigin(0.5);
    this.add(this.avatarText);

    this.nameText = new Phaser.GameObjects.Text(scene, 0, 0, '', {
      fontFamily: UI_FONT,
      fontSize: '12px',
      fontStyle: 'bold',
      color: NAME_COLOR,
    }).setOrigin(0, 0.5);
    this.add(this.nameText);

    this.stackText = new Phaser.GameObjects.Text(scene, 0, 0, '', {
      fontFamily: UI_FONT,
      fontSize: '12px',
      fontStyle: 'bold',
      color: STACK_COLOR,
    }).setOrigin(0, 0.5);
    this.add(this.stackText);

    this.turnTagBg = new Phaser.GameObjects.Graphics(scene);
    this.turnTagText = new Phaser.GameObjects.Text(scene, 0, 0, 'Your turn', {
      fontFamily: DISPLAY_FONT,
      fontSize: '14px',
      color: PALETTE_CSS.ink,
    }).setOrigin(0.5);
    this.turnTag = new Phaser.GameObjects.Container(scene, 0, 0, [this.turnTagBg, this.turnTagText]);
    this.turnTag.setVisible(false);
    this.add(this.turnTag);

    this.showTagBg = new Phaser.GameObjects.Graphics(scene);
    this.showTagText = new Phaser.GameObjects.Text(scene, 0, 0, '', {
      fontFamily: DISPLAY_FONT,
      fontSize: '14px',
      color: PALETTE_CSS.ink,
    }).setOrigin(0.5);
    this.showTag = new Phaser.GameObjects.Container(scene, 0, 0, [this.showTagBg, this.showTagText]);
    this.showTag.setVisible(false);
    this.add(this.showTag);

    this.emptyRing = new Phaser.GameObjects.Graphics(scene);
    this.add(this.emptyRing);

    this.emptyPlus = new Phaser.GameObjects.Text(scene, 0, 0, '+', {
      fontFamily: UI_FONT,
      fontSize: '18px',
      fontStyle: 'bold',
      color: '#ffffff',
    }).setOrigin(0.5).setAlpha(EMPTY_ALPHA);
    this.add(this.emptyPlus);

    this.setVisible(false);
  }

  applySizing(sizing: SeatSizing): void {
    this.sizing = sizing;
  }

  /** Where the middle of the table is, in scene coordinates (this seat's bet lies towards it). */
  setTableCentre(x: number, y: number): void {
    this.tableCentre = { x, y };
  }

  /** Draw the seat for a player, or as an open seat when `view` is null. */
  updateSeat(view: SeatView | null): void {
    this.view = view;
    if (!view) {
      this.pendingDeal = null;
      this.renderEmpty();
      return;
    }
    this.renderOccupied(view);
  }

  /** Ask for the next hole cards this seat shows to be dealt in rather than just appearing. */
  queueDeal(deal: SeatDeal): void {
    this.pendingDeal = deal;
  }

  /** Per-frame clock update for the seat on the clock. */
  setTimer(frac: number, level: TimerLevel, secondsLabel: string): void {
    this.timerFrac = Math.max(0, Math.min(1, frac));
    this.timerLevel = level;
    if (secondsLabel !== this.timerSeconds) {
      this.timerSeconds = secondsLabel;
      if (this.view?.isActive) this.avatarText.setText(secondsLabel).setVisible(true);
    }
    if (this.view?.isActive) {
      this.drawTimer();
      if (!this.winner) this.glow.setTint(timerColor(level));
    }
  }

  /** Centre of the hole cards in scene coordinates: where action callouts and winnings appear. */
  getCardsCentre(): { x: number; y: number } {
    return { x: this.x, y: this.y + this.cardsCentreY() * this.scaleY };
  }

  /**
   * What a tap or click at this scene position asks to show: the index of the face-down
   * (to the table) hole card under it, every such card when it lands on the "Show cards?"
   * prompt, or null when it hits neither or there is nothing left to show.
   */
  showTargetAt(sceneX: number, sceneY: number): number[] | null {
    const view = this.view;
    if (!view || !view.canShow || !this.visible) return null;
    const x = (sceneX - this.x) / this.scaleX;
    const y = (sceneY - this.y) / this.scaleY;
    const hidden = view.tabled.map((t, i) => (t ? -1 : i)).filter((i) => i >= 0);
    if (this.showTagBounds?.contains(x, y)) return hidden.length > 0 ? hidden : null;

    // The nameplate covers the bottom of the cards; a tap there is not on a card.
    const plateTop = this.plateCentreY() - this.sizing.plateHeight / 2;
    if (y > plateTop) return null;
    const halfW = this.sizing.holeWidth / 2;
    const halfH = this.cardHeight / 2;
    const cards = [this.card1, this.card2];
    for (const i of hidden) {
      const card = cards[i];
      if (card && Math.abs(x - card.x) <= halfW && Math.abs(y - card.y) <= halfH) return [i];
    }
    return null;
  }

  /** Mark the seat that is collecting the pot. Persists across re-renders. */
  setWinnerHighlight(on: boolean): void {
    if (this.winner === on) return;
    this.winner = on;
    if (this.view) this.renderOccupied(this.view);
  }

  /** Push a seat into the background while someone else's winning hand is shown. */
  setShowdownDim(on: boolean): void {
    if (this.showdownDim === on) return;
    this.showdownDim = on;
    this.applyAlpha();
  }

  /**
   * Highlight / dim this seat's two hole cards for the showdown.
   * `null` clears both. Otherwise the listed indices glow and the rest dim.
   */
  applyShowdownHighlight(highlightIndices: number[] | null): void {
    const cards = [this.card1, this.card2];
    for (let i = 0; i < cards.length; i++) {
      if (highlightIndices == null) {
        cards[i].setHighlight(false);
        cards[i].setDimmed(false);
      } else if (highlightIndices.includes(i)) {
        cards[i].setDimmed(false);
        cards[i].setHighlight(true);
      } else {
        cards[i].setHighlight(false);
        cards[i].setDimmed(true);
      }
    }
  }

  // --- geometry -------------------------------------------------------------
  // The container's origin is the middle of the whole seat (cards + plate), so
  // seats sit evenly around the table whichever side they are on.

  private get cardHeight(): number {
    return Math.round(this.sizing.holeWidth * 1.4);
  }

  private plateCentreY(): number {
    return (this.cardHeight * CARD_REVEAL) / 2;
  }

  private cardsCentreY(): number {
    return this.plateCentreY() - this.sizing.plateHeight / 2 - this.cardHeight * (CARD_REVEAL - 0.5);
  }

  // --- rendering ------------------------------------------------------------

  /** Hide the picture and let go of its texture, which the scene may be about to free. */
  private hideAvatarImage(): void {
    this.avatarImage.setTexture(TEX.glow).setVisible(false);
  }

  private renderEmpty(): void {
    this.setVisible(true);
    this.setEmphasis('idle');
    this.setAlpha(1);
    this.plate.clear();
    this.timer.clear();
    this.avatar.clear();
    this.hideAvatarImage();
    this.avatarText.setVisible(false);
    this.nameText.setVisible(false);
    this.stackText.setVisible(false);
    this.turnTag.setVisible(false);
    this.hideShowTag();
    this.card1.hide();
    this.card2.hide();
    const r = this.sizing.emptySize / 2;
    this.emptyRing.clear();
    this.emptyRing.lineStyle(1.5, EMPTY_COLOR, EMPTY_ALPHA);
    this.emptyRing.strokeCircle(0, 0, r);
    this.emptyPlus.setFontSize(Math.round(this.sizing.emptySize * 0.6));
    this.emptyPlus.setVisible(true);
  }

  private renderOccupied(view: SeatView): void {
    this.setVisible(true);
    this.emptyRing.clear();
    this.emptyPlus.setVisible(false);

    const s = this.sizing;
    const plateW = s.plateWidth;
    const plateH = s.plateHeight;
    const plateY = this.plateCentreY();
    const radius = plateH / 2;
    const active = view.isActive && !this.winner;

    // Hole cards, fanned and tucked behind the plate. Folded hands are mucked,
    // except the local player's, which stay (faded) so they can see what they let go.
    // A folded player who turns a card over gets their cards back on the table.
    const anyTabled = view.tabled.some((t) => t);
    const showCards = view.cards != null && view.cards.length >= 2
      && (!view.isFolded || view.isLocalUser || anyTabled);
    const cardY = this.cardsCentreY();
    const spread = s.holeWidth * 0.56;
    // The local player's own cards are always face up to them, so a card they have shown
    // to the table rises and gets an outline instead.
    const tabledMine = [0, 1].map((i) => view.isLocalUser && !!view.tabled[i]);
    const lift = this.cardHeight * TABLED_LIFT;
    this.card1.setCardSize(s.holeWidth);
    this.card2.setCardSize(s.holeWidth);
    this.card1.setHome(-spread, cardY - (tabledMine[0] ? lift : 0), -CARD_FAN_DEG);
    this.card2.setHome(spread, cardY - (tabledMine[1] ? lift : 0), CARD_FAN_DEG);
    this.card1.setTabled(showCards && tabledMine[0]);
    this.card2.setTabled(showCards && tabledMine[1]);
    if (showCards) {
      const cards = view.cards!;
      const deal = this.pendingDeal;
      // A card shown to the table is meant to be read, folded hand or not.
      this.card1.setFolded(view.isFolded && !view.tabled[0]);
      this.card2.setFolded(view.isFolded && !view.tabled[1]);
      if (deal) {
        this.card1.dealIn(cards[0], deal.delayMs, deal.fromDx, deal.fromDy);
        this.card2.dealIn(cards[1], deal.delayMs + 90, deal.fromDx, deal.fromDy);
      } else {
        this.card1.showCard(cards[0]);
        this.card2.showCard(cards[1]);
      }
      this.pendingDeal = null;
    } else {
      this.card1.hide();
      this.card2.hide();
    }

    // Nameplate.
    const borderColor = this.winner ? PALETTE.brassBright : active ? timerColor(this.timerLevel) : PALETTE.brass;
    const borderAlpha = this.winner || active ? 1 : BORDER_IDLE_ALPHA;
    const borderWidth = this.winner || active ? 2.5 : 1;
    this.plate.clear();
    this.plate.fillStyle(0x000000, 0.35);
    this.plate.fillRoundedRect(-plateW / 2 + 1, plateY - plateH / 2 + 3, plateW, plateH, radius);
    this.plate.fillStyle(PALETTE.plate, view.isFolded ? PLATE_FOLDED_ALPHA : PLATE_ALPHA);
    this.plate.fillRoundedRect(-plateW / 2, plateY - plateH / 2, plateW, plateH, radius);
    this.plate.lineStyle(borderWidth, borderColor, borderAlpha);
    this.plate.strokeRoundedRect(-plateW / 2, plateY - plateH / 2, plateW, plateH, radius);

    // Avatar disc at the left end of the plate. On the clock it becomes the countdown.
    const avR = radius - 3;
    const avX = -plateW / 2 + radius;
    this.avatar.clear();
    this.avatar.fillStyle(active ? AVATAR_ACTIVE_BG : AVATAR_BG, 1);
    this.avatar.fillCircle(avX, plateY, avR);
    if (!active) {
      this.avatar.lineStyle(1.5, PALETTE.brass, this.winner ? 1 : 0.45);
      this.avatar.strokeCircle(avX, plateY, avR);
    }
    // A profile picture fills the disc. On the clock it is dimmed so the countdown reads over it.
    const countdown = active && this.timerSeconds ? this.timerSeconds : '';
    const pictureKey = view.avatarKey && this.scene.textures.exists(view.avatarKey) ? view.avatarKey : null;
    if (pictureKey) {
      this.avatarImage.setTexture(pictureKey);
      this.avatarImage.setDisplaySize((avR - 1) * 2, (avR - 1) * 2);
      this.avatarImage.setPosition(avX, plateY);
      if (active) this.avatarImage.setTint(0x555555);
      else this.avatarImage.clearTint();
      this.avatarImage.setVisible(true);
    } else {
      this.hideAvatarImage();
    }
    this.avatarText.setFontSize(Math.round(avR * 1.0));
    this.avatarText.setText(countdown || view.name.charAt(0).toUpperCase());
    this.avatarText.setPosition(avX, plateY);
    this.avatarText.setVisible(!pictureKey || countdown !== '');

    // Name and stack.
    const textX = avX + radius + 3;
    const textW = plateW / 2 - radius * 0.6 - textX;
    this.nameText.setFontSize(s.nameSize);
    this.nameText.setColor(this.winner ? PALETTE_CSS.brassBright : view.isFolded ? FOLDED_TEXT_COLOR : NAME_COLOR);
    this.nameText.setText(view.name);
    this.fitText(this.nameText, view.name, textW);
    this.nameText.setPosition(textX, plateY - s.stackSize * 0.62);
    this.nameText.setVisible(true);

    this.stackText.setFontSize(s.stackSize);
    this.stackText.setColor(view.isFolded ? FOLDED_TEXT_COLOR : STACK_COLOR);
    this.stackText.setText(view.chipCount != null ? formatChips(view.chipCount) : '');
    // "$123.45 (246.9 BB)" is long: shrink it to the plate rather than cut digits off.
    for (let size = s.stackSize; this.stackText.width > textW && size > 8; size--) {
      this.stackText.setFontSize(size - 1);
    }
    this.stackText.setPosition(textX, plateY + s.nameSize * 0.62);
    this.stackText.setVisible(true);

    // "Your turn" tag on the local player's seat, placed where their bet is not:
    // beside the plate for seats above or below the table, above the cards for
    // seats at its ends.
    const showTag = active && view.isLocalUser;
    if (showTag) {
      const tagSize = Math.round(s.nameSize * 1.25);
      this.turnTagText.setFontSize(tagSize);
      const tw = this.turnTagText.width + tagSize * 1.4;
      const th = this.turnTagText.height + tagSize * 0.35;
      const tip = th * 0.3;
      const dx = this.tableCentre.x - this.x;
      const dy = this.tableCentre.y - this.y;
      const atTableEnd = Math.abs(dx) > Math.abs(dy) * 1.5;
      this.turnTagBg.clear();
      this.turnTagBg.fillStyle(PALETTE.brassBright, 1);
      this.turnTagBg.fillRoundedRect(-tw / 2, -th / 2, tw, th, th / 2);
      let tagX = 0;
      let tagY = cardY - this.cardHeight / 2 - th / 2 - tip - 2;
      let bobX = 0;
      let bobY = -th * 0.22;
      if (atTableEnd) {
        this.turnTagBg.fillTriangle(-tip, th / 2 - 1, tip, th / 2 - 1, 0, th / 2 + tip);
      } else {
        // Sit on the side of the plate that faces the middle of the canvas.
        const side = dx >= 0 ? 1 : -1;
        tagX = side * (plateW / 2 + tip + 4 + tw / 2);
        tagY = plateY;
        bobX = side * th * 0.22;
        bobY = 0;
        const edge = -side * (tw / 2 - 1);
        this.turnTagBg.fillTriangle(edge, -tip, edge, tip, edge - side * tip, 0);
      }
      if (!this.turnTag.visible) {
        this.turnTag.setPosition(tagX, tagY);
        this.turnTag.setVisible(true);
        this.stopTurnTagTween();
        if (!this.reducedMotion) {
          this.turnTagTween = this.scene.tweens.add({
            targets: this.turnTag,
            x: tagX + bobX,
            y: tagY + bobY,
            duration: 420,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
          });
        }
      }
    } else if (this.turnTag.visible) {
      this.stopTurnTagTween();
      this.turnTag.setVisible(false);
    }

    // "Show cards?" over the local player's hand once the hand is over. Tapping a card
    // shows that card; tapping the prompt shows whatever is still face down.
    if (view.canShow && showCards) {
      const tagSize = Math.round(s.nameSize * 1.15);
      this.showTagText.setFontSize(tagSize);
      this.showTagText.setText(anyTabled ? 'Show the other?' : 'Show cards?');
      const tw = this.showTagText.width + tagSize * 1.4;
      const th = this.showTagText.height + tagSize * 0.35;
      const tagY = cardY - this.cardHeight / 2 - (anyTabled ? lift : 0) - th / 2 - 5;
      this.showTagBg.clear();
      this.showTagBg.fillStyle(0x000000, 0.4);
      this.showTagBg.fillRoundedRect(-tw / 2 + 1, -th / 2 + 2, tw, th, th / 2);
      this.showTagBg.fillStyle(PALETTE.brassBright, 1);
      this.showTagBg.fillRoundedRect(-tw / 2, -th / 2, tw, th, th / 2);
      this.showTagBounds = new Phaser.Geom.Rectangle(-tw / 2, tagY - th / 2, tw, th);
      if (!this.showTag.visible || this.showTag.getData('restY') !== tagY) {
        this.stopShowTagTween();
        this.showTag.setData('restY', tagY);
        this.showTag.setPosition(0, tagY);
        this.showTag.setVisible(true);
        if (!this.reducedMotion) {
          this.showTagTween = this.scene.tweens.add({
            targets: this.showTag,
            y: tagY - th * 0.18,
            duration: 520,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
          });
        }
      }
    } else {
      this.hideShowTag();
    }

    // Glow behind everything.
    if (this.winner || active) {
      this.glow.setVisible(true);
      this.glow.setPosition(0, plateY * 0.35);
      this.glow.setDisplaySize(plateW * 2.4, (plateH + this.cardHeight) * 2.6);
      this.glow.setTint(this.winner ? PALETTE.brassBright : timerColor(this.timerLevel));
    } else {
      this.glow.setVisible(false);
    }

    this.setEmphasis(this.winner ? 'winner' : active ? 'active' : 'idle');
    this.applyAlpha();
    this.drawTimer();
  }

  /** The countdown: a ring that drains around the avatar and a bar under the plate. */
  private drawTimer(): void {
    this.timer.clear();
    const view = this.view;
    if (!view || !view.isActive || this.winner) return;
    const s = this.sizing;
    const plateY = this.plateCentreY();
    const radius = s.plateHeight / 2;
    const color = timerColor(this.timerLevel);
    // In the last seconds the clock throbs so it is hard to miss.
    const throb = this.timerLevel === 'urgent' && !this.reducedMotion
      ? 0.55 + 0.45 * Math.abs(Math.sin(this.scene.time.now / 160))
      : 1;

    const avX = -s.plateWidth / 2 + radius;
    const ringR = radius - 3;
    this.timer.lineStyle(3, 0x000000, 0.5);
    this.timer.strokeCircle(avX, plateY, ringR);
    if (this.timerFrac > 0) {
      this.timer.lineStyle(3.5, color, throb);
      this.timer.beginPath();
      this.timer.arc(avX, plateY, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * this.timerFrac, false);
      this.timer.strokePath();
    }

    const barH = s.timerHeight;
    const fullW = s.plateWidth - radius * 1.2;
    const barY = plateY + s.plateHeight / 2 + barH + 1;
    this.timer.fillStyle(0x000000, 0.55);
    this.timer.fillRoundedRect(-fullW / 2, barY - barH / 2, fullW, barH, barH / 2);
    if (this.timerFrac > 0) {
      this.timer.fillStyle(color, throb);
      this.timer.fillRoundedRect(-fullW / 2, barY - barH / 2, Math.max(barH, fullW * this.timerFrac), barH, barH / 2);
    }
  }

  private applyAlpha(): void {
    const folded = this.view?.isFolded ?? false;
    let alpha: number;
    if (this.winner) {
      alpha = 1;
    } else if (this.showdownDim) {
      const shown = this.view?.tabled.some((t) => t) ?? false;
      alpha = shown ? SHOWDOWN_DIM_SHOWN_ALPHA : folded ? 0.35 : SHOWDOWN_DIM_ALPHA;
    } else {
      alpha = folded ? FOLDED_SEAT_ALPHA : 1;
    }
    // A seat that is being asked "Show cards?" must stay easy to see and tap.
    if (this.view?.canShow) alpha = Math.max(alpha, SHOWDOWN_DIM_SHOWN_ALPHA);
    this.setAlpha(alpha);
  }

  /** Start or stop the grow-and-pulse that marks the seat on the clock or the winner. */
  private setEmphasis(next: 'idle' | 'active' | 'winner'): void {
    if (next === this.emphasis) return;
    this.emphasis = next;
    this.scene.tweens.killTweensOf(this);
    if (this.glowTween) {
      this.glowTween.stop();
      this.glowTween = null;
    }
    const scale = next === 'winner' ? WINNER_SCALE : next === 'active' ? ACTIVE_SCALE : 1;
    if (this.reducedMotion) {
      this.setScale(scale);
    } else {
      this.scene.tweens.add({
        targets: this,
        scale,
        duration: next === 'idle' ? 180 : 260,
        ease: next === 'idle' ? 'Quad.easeOut' : 'Back.easeOut',
      });
    }
    this.setDepth(next === 'idle' ? 5 : 6);
    if (next === 'idle') return;
    this.glow.setAlpha(1);
    if (!this.reducedMotion) {
      this.glowTween = this.scene.tweens.add({
        targets: this.glow,
        alpha: { from: 1, to: next === 'winner' ? 0.6 : 0.45 },
        duration: next === 'winner' ? 420 : 650,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }
  }

  private hideShowTag(): void {
    this.stopShowTagTween();
    this.showTag.setVisible(false);
    this.showTagBounds = null;
  }

  private stopShowTagTween(): void {
    if (this.showTagTween) {
      this.showTagTween.stop();
      this.showTagTween = null;
    }
  }

  private stopTurnTagTween(): void {
    if (this.turnTagTween) {
      this.turnTagTween.stop();
      this.turnTagTween = null;
    }
  }

  /** Shorten `full` with an ellipsis until it fits `maxWidth`. */
  private fitText(text: Phaser.GameObjects.Text, full: string, maxWidth: number): void {
    let value = full;
    while (text.width > maxWidth && value.length > 1) {
      value = value.substring(0, value.length - 1);
      text.setText(value.trimEnd() + '…');
    }
  }
}
