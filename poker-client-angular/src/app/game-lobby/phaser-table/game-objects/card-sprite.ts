import Phaser from 'phaser';
import { CardSuit, CardValue } from '../../../poker/poker-models';
import { SeatCard } from '../../../game/game-models';
import { PALETTE } from '../table-theme';

const SUIT_SYMBOLS: Record<CardSuit, string> = {
  [CardSuit.HEART]: '\u2665',
  [CardSuit.DIAMOND]: '\u2666',
  [CardSuit.CLUB]: '\u2663',
  [CardSuit.SPADE]: '\u2660',
};

const SUIT_COLORS: Record<CardSuit, string> = {
  [CardSuit.HEART]: '#dc2626',
  [CardSuit.DIAMOND]: '#2563eb',
  [CardSuit.CLUB]: '#15803d',
  [CardSuit.SPADE]: '#1e293b',
};

const RANK_LABELS: Record<CardValue, string> = {
  [CardValue.TWO]: '2',
  [CardValue.THREE]: '3',
  [CardValue.FOUR]: '4',
  [CardValue.FIVE]: '5',
  [CardValue.SIX]: '6',
  [CardValue.SEVEN]: '7',
  [CardValue.EIGHT]: '8',
  [CardValue.NINE]: '9',
  [CardValue.TEN]: '10',
  [CardValue.JACK]: 'J',
  [CardValue.QUEEN]: 'Q',
  [CardValue.KING]: 'K',
  [CardValue.ACE]: 'A',
};

const FACE_COLOR = 0xfffdf7;
const BORDER_COLOR = 0x000000;
const BORDER_ALPHA = 0.12;
const SHADOW_ALPHA = 0.4;
const RANK_FONT = 'Georgia, serif';

const BACK_BORDER = PALETTE.ivory;
const BACK_COLOR = 0x8c1326;
const BACK_PATTERN = 0xc8475a;

const HIGHLIGHT_COLOR = PALETTE.brass;
const DIM_ALPHA = 0.4;
const FOLDED_ALPHA = 0.45;
const HIGHLIGHT_SCALE = 1.1;
const FLIP_MS = 260;
const SLIDE_MS = 300;

const BACK_KEY = 'back';

function keyOf(seatCard: SeatCard): string {
  return seatCard.showCard ? `${seatCard.card.value}-${seatCard.card.suit}` : BACK_KEY;
}

/**
 * One playing card. Besides drawing a face or a back it owns its own motion:
 * sliding in from somewhere else (`dealIn`), flipping from back to face, and the
 * showdown highlight. Callers place it with `setHome`, which is ignored while the
 * card is sliding so a re-render never yanks a card out of its animation.
 */
export class CardSprite extends Phaser.GameObjects.Container {
  private highlight: Phaser.GameObjects.Graphics;
  private shadow: Phaser.GameObjects.Graphics;
  private bg: Phaser.GameObjects.Graphics;
  private rankText: Phaser.GameObjects.Text;
  private suitText: Phaser.GameObjects.Text;
  private cardWidth = 40;
  private cardHeight = 56;
  private cornerRadius = 5;
  private highlightTween: Phaser.Tweens.Tween | null = null;

  /** What is drawn now: a card key, 'back', or null when hidden. */
  private shownKey: string | null = null;
  /** What the running animation will end on, or null when idle. */
  private targetKey: string | null = null;
  private motion: Phaser.Tweens.Tween[] = [];
  private sliding = false;
  private homeX = 0;
  private homeY = 0;
  private baseScale = 1;
  private flipScale = 1;
  private dimmed = false;
  private folded = false;
  private tabledMark: Phaser.GameObjects.Graphics;
  /** Size the tabled outline was last drawn at, or 0 when it is off. */
  private tabledWidth = 0;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);
    scene.add.existing(this);

    this.highlight = new Phaser.GameObjects.Graphics(scene);
    this.add(this.highlight);

    this.shadow = new Phaser.GameObjects.Graphics(scene);
    this.add(this.shadow);

    this.bg = new Phaser.GameObjects.Graphics(scene);
    this.add(this.bg);

    this.rankText = new Phaser.GameObjects.Text(scene, 0, 0, '', {
      fontSize: '18px',
      fontFamily: RANK_FONT,
      fontStyle: 'bold',
      color: '#000000',
      align: 'center',
    }).setOrigin(0.5);
    this.add(this.rankText);

    this.suitText = new Phaser.GameObjects.Text(scene, 0, 0, '', {
      fontSize: '22px',
      fontFamily: RANK_FONT,
      color: '#000000',
      align: 'center',
    }).setOrigin(0.5);
    this.add(this.suitText);

    this.tabledMark = new Phaser.GameObjects.Graphics(scene);
    this.add(this.tabledMark);

    this.setVisible(false);
  }

  /** Where the card rests (and its tilt, in degrees). Ignored mid-slide. */
  setHome(x: number, y: number, angle = 0): void {
    this.homeX = x;
    this.homeY = y;
    this.setAngle(angle);
    if (!this.sliding) this.setPosition(x, y);
  }

  /**
   * Show a card. A card that was face down and is now face up flips over rather
   * than switching instantly; everything else draws immediately.
   */
  showCard(seatCard: SeatCard): void {
    const key = keyOf(seatCard);
    if (this.targetKey != null) {
      if (this.targetKey === key) return; // already animating towards this
      this.stopMotion();
    }
    if (this.visible && this.shownKey === BACK_KEY && key !== BACK_KEY) {
      this.targetKey = key;
      this.flip(seatCard, 0);
      return;
    }
    this.draw(seatCard);
    this.setVisible(true);
  }

  /**
   * Deal the card in: it appears face down at an offset from its home, slides
   * home after `delayMs`, then turns over if it is meant to be seen.
   */
  dealIn(seatCard: SeatCard, delayMs: number, fromDx: number, fromDy: number): void {
    this.stopMotion();
    this.targetKey = keyOf(seatCard);
    this.drawBack();
    this.shownKey = BACK_KEY;
    this.setVisible(true);
    this.sliding = true;
    this.setPosition(this.homeX + fromDx, this.homeY + fromDy);
    this.setAlpha(0);
    this.motion.push(this.scene.tweens.add({
      targets: this,
      x: this.homeX,
      y: this.homeY,
      alpha: this.restAlpha(),
      delay: delayMs,
      duration: SLIDE_MS,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.sliding = false;
        this.setPosition(this.homeX, this.homeY);
        if (seatCard.showCard) {
          this.flip(seatCard, 60);
        } else {
          this.targetKey = null;
        }
      },
    }));
  }

  hide(): void {
    this.stopMotion();
    this.shownKey = null;
    this.setVisible(false);
  }

  /** Gold pulsing glow + slight scale-up to mark a winning card. */
  setHighlight(on: boolean): void {
    if (this.highlightTween) {
      this.highlightTween.stop();
      this.highlightTween = null;
    }
    this.highlight.clear();
    this.baseScale = on ? HIGHLIGHT_SCALE : 1;
    this.applyScale();
    if (!on) return;
    const w = this.cardWidth;
    const h = this.cardHeight;
    const r = this.cornerRadius;
    const pad = Math.max(2, Math.round(w * 0.07));
    for (let g = 0; g < 4; g++) {
      const a = 0.42 * (1 - g / 4);
      const gp = pad * (g + 1);
      this.highlight.fillStyle(HIGHLIGHT_COLOR, a);
      this.highlight.fillRoundedRect(-w / 2 - gp, -h / 2 - gp, w + gp * 2, h + gp * 2, r + gp);
    }
    this.highlight.setAlpha(1);
    this.highlightTween = this.scene.tweens.add({
      targets: this.highlight,
      alpha: { from: 1, to: 0.5 },
      duration: 600,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }

  /** Fade a non-winning card so the highlighted ones stand out. */
  setDimmed(on: boolean): void {
    this.dimmed = on;
    if (!this.sliding) this.setAlpha(this.restAlpha());
  }

  /** Fade a folded hand (only the local player's folded cards stay on the table). */
  setFolded(on: boolean): void {
    this.folded = on;
    if (!this.sliding) this.setAlpha(this.restAlpha());
  }

  /**
   * Outline a card its owner has shown to the table. Their own cards are always face up
   * for them, so this is how they tell a tabled card from one only they can see.
   */
  setTabled(on: boolean): void {
    const width = on ? this.cardWidth : 0;
    if (width === this.tabledWidth) return;
    this.tabledWidth = width;
    this.tabledMark.clear();
    if (!on) return;
    const w = this.cardWidth;
    const h = this.cardHeight;
    this.tabledMark.lineStyle(Math.max(2, w * 0.07), HIGHLIGHT_COLOR, 1);
    this.tabledMark.strokeRoundedRect(-w / 2, -h / 2, w, h, this.cornerRadius);
  }

  setCardSize(width: number): void {
    this.cardWidth = width;
    this.cardHeight = Math.round(width * 1.4);
    this.cornerRadius = Math.max(3, Math.round(width * 0.1));
  }

  private restAlpha(): number {
    if (this.dimmed) return DIM_ALPHA;
    return this.folded ? FOLDED_ALPHA : 1;
  }

  private applyScale(): void {
    this.setScale(this.baseScale * this.flipScale, this.baseScale);
  }

  /** Turn the card over: squeeze to an edge, swap the drawing, open back out. */
  private flip(seatCard: SeatCard, delayMs: number): void {
    let swapped = false;
    this.motion.push(this.scene.tweens.addCounter({
      from: 0,
      to: 1,
      delay: delayMs,
      duration: FLIP_MS,
      ease: 'Sine.easeInOut',
      onUpdate: (tween) => {
        const t = tween.getValue() ?? 0;
        if (!swapped && t >= 0.5) {
          swapped = true;
          this.draw(seatCard);
        }
        this.flipScale = Math.max(0.02, Math.abs(Math.cos(Math.PI * t)));
        this.applyScale();
      },
      onComplete: () => {
        if (!swapped) this.draw(seatCard);
        this.flipScale = 1;
        this.applyScale();
        this.targetKey = null;
      },
    }));
  }

  private stopMotion(): void {
    for (const t of this.motion) t.stop();
    this.motion = [];
    this.targetKey = null;
    this.sliding = false;
    this.flipScale = 1;
    this.applyScale();
    this.setPosition(this.homeX, this.homeY);
    this.setAlpha(this.restAlpha());
  }

  private draw(seatCard: SeatCard): void {
    if (seatCard.showCard) {
      const rank = RANK_LABELS[seatCard.card.value] ?? '?';
      const suit = SUIT_SYMBOLS[seatCard.card.suit] ?? '';
      const color = SUIT_COLORS[seatCard.card.suit] ?? '#000000';
      this.drawFace(rank, suit, color);
    } else {
      this.drawBack();
    }
    this.shownKey = keyOf(seatCard);
  }

  private drawFace(rank: string, suit: string, color: string): void {
    const w = this.cardWidth;
    const h = this.cardHeight;
    const r = this.cornerRadius;

    this.shadow.clear();
    this.shadow.fillStyle(0x000000, SHADOW_ALPHA);
    this.shadow.fillRoundedRect(-w / 2 + 1, -h / 2 + 3, w, h, r);

    this.bg.clear();
    this.bg.fillStyle(FACE_COLOR, 1);
    this.bg.fillRoundedRect(-w / 2, -h / 2, w, h, r);
    this.bg.lineStyle(1, BORDER_COLOR, BORDER_ALPHA);
    this.bg.strokeRoundedRect(-w / 2, -h / 2, w, h, r);

    const rankSize = Math.max(10, Math.round(w * 0.5));
    this.rankText.setFontSize(rankSize);
    this.rankText.setFontFamily(RANK_FONT);
    this.rankText.setColor(color);
    this.rankText.setText(rank);
    this.rankText.setPosition(0, -h * 0.17);
    this.rankText.setVisible(true);

    const suitSize = Math.max(12, Math.round(w * 0.62));
    this.suitText.setFontSize(suitSize);
    this.suitText.setFontFamily(RANK_FONT);
    this.suitText.setColor(color);
    this.suitText.setText(suit);
    this.suitText.setPosition(0, h * 0.2);
    this.suitText.setVisible(true);
  }

  private drawBack(): void {
    const w = this.cardWidth;
    const h = this.cardHeight;
    const r = this.cornerRadius;
    const inset = Math.max(2, Math.round(w * 0.07));

    this.shadow.clear();
    this.shadow.fillStyle(0x000000, SHADOW_ALPHA);
    this.shadow.fillRoundedRect(-w / 2 + 1, -h / 2 + 3, w, h, r);

    this.bg.clear();
    this.bg.fillStyle(BACK_BORDER, 1);
    this.bg.fillRoundedRect(-w / 2, -h / 2, w, h, r);
    this.bg.fillStyle(BACK_COLOR, 1);
    this.bg.fillRoundedRect(-w / 2 + inset, -h / 2 + inset, w - inset * 2, h - inset * 2, Math.max(1, r - inset));
    // A diamond in the middle, the way a club deck is usually backed.
    const dw = (w - inset * 2) * 0.34;
    const dh = (h - inset * 2) * 0.34;
    this.bg.lineStyle(Math.max(1, w * 0.035), BACK_PATTERN, 1);
    this.bg.beginPath();
    this.bg.moveTo(0, -dh);
    this.bg.lineTo(dw, 0);
    this.bg.lineTo(0, dh);
    this.bg.lineTo(-dw, 0);
    this.bg.closePath();
    this.bg.strokePath();
    this.bg.strokeRoundedRect(
      -w / 2 + inset * 2, -h / 2 + inset * 2, w - inset * 4, h - inset * 4, Math.max(1, r - inset * 2),
    );

    this.rankText.setVisible(false);
    this.suitText.setVisible(false);
  }
}
