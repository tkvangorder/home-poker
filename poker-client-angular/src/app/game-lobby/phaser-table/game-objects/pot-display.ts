import Phaser from 'phaser';
import { Pot } from '../../../game/game-models';
import { ChipStackView } from './chip-stack-view';
import { chipStackFor } from '../utils/chip-stack';
import { DISPLAY_FONT, PALETTE, PALETTE_CSS, UI_FONT, formatChips } from '../table-theme';

const COUNT_MS = 450;
const POT_CHIPS = 15;
const CHIPS_PER_COLUMN = 5;

/**
 * The pot in the middle of the table: stacked chips and a running total that
 * counts up (and bumps) whenever chips are pulled in.
 */
export class PotDisplay extends Phaser.GameObjects.Container {
  private bg: Phaser.GameObjects.Graphics;
  private stack: ChipStackView;
  private label: Phaser.GameObjects.Text;
  private amount: Phaser.GameObjects.Text;
  private chipSize = 18;
  private labelSize = 9;
  private amountSize = 15;
  /** Cents currently shown (mid count-up this trails `target`). */
  private shown = 0;
  private target = 0;
  private bigBlind = 0;
  private counter: Phaser.Tweens.Tween | null = null;
  private suppressed = false;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);
    scene.add.existing(this);

    this.bg = new Phaser.GameObjects.Graphics(scene);
    this.add(this.bg);

    this.stack = new ChipStackView(scene);
    this.add(this.stack);

    this.label = new Phaser.GameObjects.Text(scene, 0, 0, 'Pot', {
      fontFamily: UI_FONT,
      fontSize: `${this.labelSize}px`,
      color: PALETTE_CSS.muted,
      fontStyle: 'bold',
    }).setOrigin(0, 0.5);
    this.add(this.label);

    this.amount = new Phaser.GameObjects.Text(scene, 0, 0, '', {
      fontFamily: DISPLAY_FONT,
      fontSize: `${this.amountSize}px`,
      color: PALETTE_CSS.brassBright,
    }).setOrigin(0, 0.5);
    this.add(this.amount);

    this.setVisible(false);
  }

  updatePots(pots: Pot[], bigBlindCents = 0): void {
    const total = pots.reduce((s, p) => s + p.amount, 0);
    this.bigBlind = bigBlindCents;
    if (total === this.target) {
      // Same pot, but the way amounts are written may have changed.
      this.redraw();
      this.refreshVisibility();
      return;
    }
    const grew = total > this.target;
    this.target = total;
    this.stopCounter();
    if (grew && total > 0 && !this.suppressed) {
      this.counter = this.scene.tweens.addCounter({
        from: this.shown,
        to: total,
        duration: COUNT_MS,
        ease: 'Cubic.easeOut',
        onUpdate: (tween) => {
          this.shown = Math.round(tween.getValue() ?? total);
          this.redraw();
        },
        onComplete: () => {
          this.counter = null;
          this.shown = total;
          this.redraw();
        },
      });
      this.bump();
    } else {
      this.shown = total;
    }
    this.redraw();
    this.refreshVisibility();
  }

  /** Hide the pot while it is being paid out; cleared when the next hand's pot arrives. */
  setSuppressed(on: boolean): void {
    this.suppressed = on;
    this.refreshVisibility();
  }

  /** A quick swell, used when chips land in the pot. */
  bump(): void {
    this.scene.tweens.killTweensOf(this);
    this.setScale(1);
    this.scene.tweens.add({
      targets: this,
      scale: 1.12,
      duration: 110,
      yoyo: true,
      ease: 'Quad.easeOut',
    });
  }

  resize(chipSize: number, labelSize: number, amountSize: number): void {
    this.chipSize = chipSize;
    this.labelSize = labelSize;
    this.amountSize = amountSize;
    this.label.setFontSize(labelSize);
    this.amount.setFontSize(amountSize);
    this.redraw();
  }

  private refreshVisibility(): void {
    this.setVisible(this.target > 0 && !this.suppressed);
  }

  private stopCounter(): void {
    if (this.counter) {
      this.counter.stop();
      this.counter = null;
    }
  }

  private redraw(): void {
    if (this.target <= 0) return;
    this.amount.setText(formatChips(this.shown));
    this.stack.setChips(chipStackFor(this.target, this.bigBlind, POT_CHIPS), this.chipSize, CHIPS_PER_COLUMN);

    const gap = this.chipSize * 0.5;
    const padX = this.chipSize * 0.7;
    const stackW = this.stack.stackWidth;
    const textW = Math.max(this.label.width, this.amount.width);
    const pillW = padX + stackW + gap + textW + padX * 1.3;
    const pillH = Math.max(this.chipSize * 1.5, this.amountSize + this.labelSize + 10);

    this.bg.clear();
    this.bg.fillStyle(PALETTE.ink, 0.55);
    this.bg.fillRoundedRect(-pillW / 2, -pillH / 2, pillW, pillH, pillH / 2);
    this.bg.lineStyle(1, PALETTE.brass, 0.35);
    this.bg.strokeRoundedRect(-pillW / 2, -pillH / 2, pillW, pillH, pillH / 2);

    // Sit the bottom row of chips low in the pill so the stack rises out of it.
    this.stack.setPosition(-pillW / 2 + padX + stackW / 2, pillH * 0.16);
    const textX = -pillW / 2 + padX + stackW + gap;
    this.label.setPosition(textX, -this.amountSize * 0.55);
    this.amount.setPosition(textX, this.labelSize * 0.6);
  }
}
