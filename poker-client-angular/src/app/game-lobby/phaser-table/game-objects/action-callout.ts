import Phaser from 'phaser';
import { DISPLAY_FONT, PALETTE, prefersReducedMotion } from '../table-theme';

const HOLD_MS = 1500;
const FADE_MS = 300;

/**
 * A short-lived placard announcing what a player just did ("RAISE → $4.00").
 * One per seat, reused; a new action replaces whatever is showing.
 */
export class ActionCallout extends Phaser.GameObjects.Container {
  private bg: Phaser.GameObjects.Graphics;
  private label: Phaser.GameObjects.Text;
  private fontSize = 14;
  private readonly reducedMotion = prefersReducedMotion();

  constructor(scene: Phaser.Scene) {
    super(scene, 0, 0);
    scene.add.existing(this);

    this.bg = new Phaser.GameObjects.Graphics(scene);
    this.add(this.bg);

    this.label = new Phaser.GameObjects.Text(scene, 0, 0, '', {
      fontFamily: DISPLAY_FONT,
      fontSize: `${this.fontSize}px`,
      color: '#120b07',
    }).setOrigin(0.5);
    this.add(this.label);

    this.setVisible(false);
  }

  resize(fontSize: number): void {
    this.fontSize = fontSize;
  }

  /** Pop the placard at (x, y). `emphatic` is for all-ins: bigger and it lingers. */
  show(x: number, y: number, text: string, color: string, emphatic: boolean): void {
    this.scene.tweens.killTweensOf(this);
    const size = Math.round(this.fontSize * (emphatic ? 1.5 : 1));
    this.label.setFontSize(size);
    this.label.setText(text);
    const w = this.label.width + size * 1.5;
    const h = this.label.height + size * 0.45;
    this.bg.clear();
    this.bg.fillStyle(0x000000, 0.4);
    this.bg.fillRoundedRect(-w / 2 + 1, -h / 2 + 3, w, h, h / 2);
    this.bg.fillStyle(Phaser.Display.Color.HexStringToColor(color).color, 1);
    this.bg.fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
    this.bg.lineStyle(1.5, PALETTE.ink, 0.5);
    this.bg.strokeRoundedRect(-w / 2, -h / 2, w, h, h / 2);

    this.setPosition(x, y);
    this.setVisible(true);
    this.setAlpha(1);
    if (this.reducedMotion) {
      this.setScale(1);
    } else {
      this.setScale(0.4);
      this.scene.tweens.add({ targets: this, scale: 1, duration: 220, ease: 'Back.easeOut' });
    }
    this.scene.tweens.add({
      targets: this,
      alpha: 0,
      delay: emphatic ? HOLD_MS * 1.4 : HOLD_MS,
      duration: FADE_MS,
      onComplete: () => this.setVisible(false),
    });
  }

  hide(): void {
    this.scene.tweens.killTweensOf(this);
    this.setVisible(false);
  }
}
