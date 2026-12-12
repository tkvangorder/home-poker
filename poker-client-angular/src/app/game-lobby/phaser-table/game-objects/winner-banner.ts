import Phaser from 'phaser';
import { TEX } from '../textures';
import { DISPLAY_FONT, PALETTE, PALETTE_CSS, UI_FONT, formatChips, prefersReducedMotion } from '../table-theme';

const PLATE_COLOR = 0x1a0f08;
const PLATE_ALPHA = 0.95;
const POP_MS = 320;
const FADE_OUT_MS = 350;
const COUNT_MS = 900;

export interface WinnerAnnouncement {
  /** Which pot, when it needs saying ("Side Pot 1", "Split pot"). Often empty. */
  caption: string;
  /** "Alice wins" / "You win". */
  headline: string;
  /** Chips won, in cents; counts up on screen. */
  amountCents: number;
  /** The winning hand, e.g. "Full House". Empty for a win without a showdown. */
  detail: string;
}

/**
 * The announcement of a pot winner: a brass-edged placard that pops in over a
 * turning fan of light, with the amount counting up. Owned by the scene; one
 * instance is reused for every stage of a showdown.
 */
export class WinnerBanner extends Phaser.GameObjects.Container {
  private rays: Phaser.GameObjects.Image;
  private halo: Phaser.GameObjects.Image;
  private plate: Phaser.GameObjects.Graphics;
  private captionText: Phaser.GameObjects.Text;
  private headlineText: Phaser.GameObjects.Text;
  private amountText: Phaser.GameObjects.Text;
  private detailText: Phaser.GameObjects.Text;
  private headlineSize = 24;
  private raysTween: Phaser.Tweens.Tween | null = null;
  private counter: Phaser.Tweens.Tween | null = null;
  private readonly reducedMotion = prefersReducedMotion();

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);
    scene.add.existing(this);

    this.rays = new Phaser.GameObjects.Image(scene, 0, 0, TEX.rays)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(PALETTE.brass)
      .setAlpha(0.5);
    this.add(this.rays);

    this.halo = new Phaser.GameObjects.Image(scene, 0, 0, TEX.glow)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(PALETTE.lamp)
      .setAlpha(0.55);
    this.add(this.halo);

    this.plate = new Phaser.GameObjects.Graphics(scene);
    this.add(this.plate);

    const text = (font: string, color: string, bold = false): Phaser.GameObjects.Text =>
      new Phaser.GameObjects.Text(scene, 0, 0, '', {
        fontFamily: font,
        fontSize: '16px',
        fontStyle: bold ? 'bold' : 'normal',
        color,
      }).setOrigin(0.5);

    this.captionText = text(UI_FONT, PALETTE_CSS.muted, true);
    this.headlineText = text(DISPLAY_FONT, PALETTE_CSS.ivory);
    this.amountText = text(DISPLAY_FONT, PALETTE_CSS.brassBright);
    this.detailText = text(UI_FONT, PALETTE_CSS.brass, true);
    this.add([this.captionText, this.headlineText, this.amountText, this.detailText]);

    this.setVisible(false);
    this.setAlpha(0);
  }

  /** `headlineSize` drives the whole placard; the other lines are set in proportion. */
  resize(headlineSize: number): void {
    this.headlineSize = headlineSize;
  }

  show(a: WinnerAnnouncement): void {
    this.stopTweens();

    const hs = this.headlineSize;
    this.captionText.setFontSize(Math.round(hs * 0.5)).setText(a.caption);
    this.headlineText.setFontSize(hs).setText(a.headline);
    this.amountText.setFontSize(Math.round(hs * 1.5));
    this.detailText.setFontSize(Math.round(hs * 0.6)).setText(a.detail);

    // Size the placard for the final amount so it doesn't breathe while counting.
    this.amountText.setText(formatChips(a.amountCents));
    const lines = [this.captionText, this.headlineText, this.amountText, this.detailText]
      .filter((t) => t.text.length > 0);
    for (const t of [this.captionText, this.detailText]) t.setVisible(t.text.length > 0);
    const gap = hs * 0.12;
    const padX = hs * 1.5;
    const padY = hs * 0.55;
    const textW = Math.max(...lines.map((t) => t.width));
    const textH = lines.reduce((sum, t) => sum + t.height, 0) + gap * (lines.length - 1);
    const w = Math.max(textW + padX * 2, hs * 9);
    const h = textH + padY * 2;
    let y = -textH / 2;
    for (const t of lines) {
      t.setPosition(0, y + t.height / 2);
      y += t.height + gap;
    }

    const r = hs * 0.5;
    this.plate.clear();
    this.plate.fillStyle(0x000000, 0.45);
    this.plate.fillRoundedRect(-w / 2 + 2, -h / 2 + 6, w, h, r);
    this.plate.fillStyle(PLATE_COLOR, PLATE_ALPHA);
    this.plate.fillRoundedRect(-w / 2, -h / 2, w, h, r);
    this.plate.lineStyle(3, PALETTE.brass, 1);
    this.plate.strokeRoundedRect(-w / 2, -h / 2, w, h, r);
    this.plate.lineStyle(1, PALETTE.brassDeep, 1);
    this.plate.strokeRoundedRect(-w / 2 + 6, -h / 2 + 6, w - 12, h - 12, Math.max(2, r - 5));

    this.rays.setDisplaySize(w * 2.1, w * 2.1);
    this.halo.setDisplaySize(w * 1.7, h * 2.6);

    this.setVisible(true);
    if (this.reducedMotion) {
      this.setAlpha(1);
      this.setScale(1);
      return;
    }

    this.setAlpha(0);
    this.setScale(0.35);
    this.scene.tweens.add({ targets: this, alpha: 1, duration: 160, ease: 'Quad.easeOut' });
    this.scene.tweens.add({ targets: this, scale: 1, duration: POP_MS, ease: 'Back.easeOut' });
    this.raysTween = this.scene.tweens.add({
      targets: this.rays,
      angle: this.rays.angle + 360,
      duration: 16000,
      repeat: -1,
    });
    this.amountText.setText(formatChips(0));
    this.counter = this.scene.tweens.addCounter({
      from: 0,
      to: a.amountCents,
      delay: 120,
      duration: COUNT_MS,
      ease: 'Cubic.easeOut',
      onUpdate: (tween) => this.amountText.setText(formatChips(Math.round(tween.getValue() ?? 0))),
      onComplete: () => this.amountText.setText(formatChips(a.amountCents)),
    });
  }

  fadeOut(): void {
    this.scene.tweens.killTweensOf(this);
    this.scene.tweens.add({
      targets: this,
      alpha: 0,
      duration: FADE_OUT_MS,
      ease: 'Quad.easeIn',
      onComplete: () => this.hide(),
    });
  }

  hide(): void {
    this.stopTweens();
    this.setAlpha(0);
    this.setVisible(false);
  }

  private stopTweens(): void {
    this.scene.tweens.killTweensOf(this);
    if (this.raysTween) {
      this.raysTween.stop();
      this.raysTween = null;
    }
    if (this.counter) {
      this.counter.stop();
      this.counter = null;
    }
  }
}
