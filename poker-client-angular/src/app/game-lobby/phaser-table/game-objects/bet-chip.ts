import Phaser from 'phaser';
import { ChipStackView } from './chip-stack-view';
import { chipStackFor } from '../utils/chip-stack';
import { PALETTE, PALETTE_CSS, UI_FONT, formatChips } from '../table-theme';

const PAD_X = 7;
const PAD_Y = 2;
const MAX_CHIPS = 5;
const SLIDE_MS = 280;

/**
 * A seat's bet for the current round: a small stack of chips on the felt with
 * the amount underneath. New chips slide in from the player's seat.
 */
export class BetChip extends Phaser.GameObjects.Container {
  private stack: ChipStackView;
  private bg: Phaser.GameObjects.Graphics;
  private text: Phaser.GameObjects.Text;
  private fontSize = 10;
  private chipWidth = 18;
  private labelW = 0;
  private homeX = 0;
  private homeY = 0;
  private amount = 0;
  private slide: Phaser.Tweens.Tween | null = null;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);
    scene.add.existing(this);

    this.stack = new ChipStackView(scene);
    this.add(this.stack);

    this.bg = new Phaser.GameObjects.Graphics(scene);
    this.add(this.bg);

    this.text = new Phaser.GameObjects.Text(scene, 0, 0, '', {
      fontFamily: UI_FONT,
      fontSize: `${this.fontSize}px`,
      color: PALETTE_CSS.brassBright,
      fontStyle: 'bold',
    }).setOrigin(0.5);
    this.add(this.text);

    this.setVisible(false);
  }

  setHome(x: number, y: number): void {
    this.homeX = x;
    this.homeY = y;
    if (!this.slide) this.setPosition(x, y);
  }

  get currentAmount(): number {
    return this.amount;
  }

  setAmount(cents: number, bigBlindCents: number): void {
    this.amount = Math.max(0, cents);
    if (cents <= 0) {
      this.stopSlide();
      this.setVisible(false);
      return;
    }
    this.text.setText(formatChips(cents));
    this.stack.setChips(chipStackFor(cents, bigBlindCents, MAX_CHIPS), this.chipWidth);
    this.redraw();
    this.setVisible(true);
  }

  /** Slide the bet in from (x, y), normally the seat that just put chips in. */
  slideInFrom(x: number, y: number): void {
    this.stopSlide();
    this.setPosition(x, y);
    this.setAlpha(0.2);
    this.slide = this.scene.tweens.add({
      targets: this,
      x: this.homeX,
      y: this.homeY,
      alpha: 1,
      duration: SLIDE_MS,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.slide = null;
      },
    });
  }

  resize(fontSize: number, chipWidth: number): void {
    this.fontSize = fontSize;
    this.chipWidth = chipWidth;
    this.text.setFontSize(fontSize);
    this.redraw();
  }

  /** Half-width of the visible bet, in pixels, for external placement (e.g. dealer button). 0 when hidden. */
  getHalfWidth(): number {
    return this.visible ? Math.max(this.labelW, this.chipWidth) / 2 : 0;
  }

  private stopSlide(): void {
    if (this.slide) {
      this.slide.stop();
      this.slide = null;
    }
    this.setAlpha(1);
    this.setPosition(this.homeX, this.homeY);
  }

  private redraw(): void {
    const w = this.text.width + PAD_X * 2;
    const h = this.text.height + PAD_Y * 2;
    this.labelW = w;
    const labelY = this.chipWidth * 0.36 + h / 2 + 2;
    this.text.setPosition(0, labelY);
    this.bg.clear();
    this.bg.fillStyle(PALETTE.ink, 0.78);
    this.bg.fillRoundedRect(-w / 2, labelY - h / 2, w, h, h / 2);
  }
}
