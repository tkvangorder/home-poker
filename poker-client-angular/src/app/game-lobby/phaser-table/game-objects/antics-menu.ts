import Phaser from 'phaser';
import { PALETTE, PALETTE_CSS, UI_FONT, prefersReducedMotion } from '../table-theme';
import { Point, anticIconKey, fanSlots, ringRadius } from '../utils/antics';

/** The fan covers a half circle that faces the middle of the table. */
const FAN_SPAN_DEG = 180;
/** Distance between two rings, centre to centre, in button sizes. */
const RING_STEP = 1.25;
const SCRIM_ALPHA = 0.55;
const COOLING_ALPHA = 0.45;
const DEPTH = 20;

export interface AnticOption {
  kind: 'emote' | 'throwable';
  /** The server's name for it. */
  id: string;
  label: string;
}

export interface AnticsMenuConfig {
  /** Centre of the fan: the middle of the tapped seat's nameplate. */
  origin: Point;
  /** Direction the fan opens in (radians, screen coordinates): towards the table centre. */
  facing: number;
  buttonSize: number;
  /** The first ring is at least this far out, so it clears the nameplate. */
  minRadius: number;
  /** One list of options per ring, innermost first. */
  rings: AnticOption[][];
  /** Whose seat the fan is on: null for the player's own, else the player to throw at. */
  targetUserId: string | null;
}

interface MenuButton {
  option: AnticOption;
  body: Phaser.GameObjects.Container;
  label: Phaser.GameObjects.Text;
  x: number;
  y: number;
  /** Seconds of cooldown the label shows now; 0 when it shows the name. */
  shownSeconds: number;
}

/**
 * The emote and throwable picker: round buttons fanned out from a seat towards the middle
 * of the table, over a scrim. Emotes are ivory discs, throwables dark discs with a brass
 * ring. It only draws and hit-tests; the scene decides what a tap means.
 */
export class AnticsMenu {
  private readonly scrim: Phaser.GameObjects.Graphics;
  private readonly root: Phaser.GameObjects.Container;
  private buttons: MenuButton[] = [];
  private buttonRadius = 0;
  private config: AnticsMenuConfig | null = null;
  private readonly reducedMotion = prefersReducedMotion();

  constructor(private readonly scene: Phaser.Scene) {
    this.scrim = scene.add.graphics().setDepth(DEPTH).setVisible(false);
    this.root = scene.add.container(0, 0).setDepth(DEPTH + 1).setVisible(false);
  }

  get isOpen(): boolean {
    return this.config != null;
  }

  /** The player the open fan throws at, or null when it is closed or on the player's own seat. */
  get targetUserId(): string | null {
    return this.config?.targetUserId ?? null;
  }

  open(config: AnticsMenuConfig): void {
    this.close();
    this.config = config;
    const size = config.buttonSize;
    this.buttonRadius = size / 2;

    this.scrim.clear();
    this.scrim.fillStyle(PALETTE.ink, SCRIM_ALPHA);
    this.scrim.fillRect(0, 0, this.scene.scale.width, this.scene.scale.height);
    this.scrim.setVisible(true);

    this.root.setPosition(config.origin.x, config.origin.y).setVisible(true);
    let radius = 0;
    let order = 0;
    for (const options of config.rings) {
      if (options.length === 0) continue;
      const floor = radius === 0 ? config.minRadius : radius + size * RING_STEP;
      radius = ringRadius(options.length, size, FAN_SPAN_DEG, floor);
      const slots = fanSlots(options.length, radius, config.facing, FAN_SPAN_DEG);
      options.forEach((option, i) => this.addButton(option, slots[i], size, order++));
    }
  }

  close(): void {
    if (!this.config) return;
    this.config = null;
    for (const button of this.buttons) this.scene.tweens.killTweensOf(button.body);
    this.root.removeAll(true);
    this.buttons = [];
    this.root.setVisible(false);
    this.scrim.setVisible(false);
  }

  /** The option under a scene point, or null. */
  optionAt(sceneX: number, sceneY: number): AnticOption | null {
    if (!this.config) return null;
    const x = sceneX - this.root.x;
    const y = sceneY - this.root.y;
    for (const button of this.buttons) {
      if (Math.hypot(x - button.x, y - button.y) <= this.buttonRadius) return button.option;
    }
    return null;
  }

  /**
   * Show which throwables are cooling down: a waiting one is dimmed and counts down in
   * place of its name. Cheap to call every frame.
   */
  showCooldowns(secondsLeft: (throwableId: string) => number): void {
    for (const button of this.buttons) {
      if (button.option.kind !== 'throwable') continue;
      const seconds = secondsLeft(button.option.id);
      if (seconds === button.shownSeconds) continue;
      button.shownSeconds = seconds;
      button.label.setText(seconds > 0 ? `${seconds}s` : button.option.label);
      button.body.setAlpha(seconds > 0 ? COOLING_ALPHA : 1);
    }
  }

  private addButton(option: AnticOption, slot: Point, size: number, order: number): void {
    const r = size / 2;
    const emote = option.kind === 'emote';
    const disc = new Phaser.GameObjects.Graphics(this.scene);
    disc.fillStyle(0x000000, 0.4);
    disc.fillCircle(1, 3, r);
    disc.fillStyle(emote ? PALETTE.ivory : PALETTE.plate, 1);
    disc.fillCircle(0, 0, r);
    if (!emote) {
      disc.lineStyle(2, PALETTE.brass, 1);
      disc.strokeCircle(0, 0, r - 1);
    }
    const icon = new Phaser.GameObjects.Image(this.scene, 0, -size * 0.11, anticIconKey(option.id))
      .setDisplaySize(size * 0.46, size * 0.46)
      .setTint(emote ? PALETTE.ink : PALETTE.brassBright);
    const label = new Phaser.GameObjects.Text(this.scene, 0, size * 0.25, option.label, {
      fontFamily: UI_FONT,
      fontSize: `${Math.max(8, Math.round(size * 0.17))}px`,
      fontStyle: 'bold',
      color: emote ? PALETTE_CSS.ink : PALETTE_CSS.brassBright,
    }).setOrigin(0.5);
    // Long names shrink to the disc rather than spill over its edge.
    const maxWidth = size * 0.82;
    if (label.width > maxWidth) label.setScale(maxWidth / label.width);

    const body = new Phaser.GameObjects.Container(this.scene, slot.x, slot.y, [disc, icon, label]);
    this.root.add(body);
    this.buttons.push({ option, body, label, x: slot.x, y: slot.y, shownSeconds: 0 });

    if (this.reducedMotion) return;
    body.setPosition(0, 0).setScale(0.4).setAlpha(0);
    this.scene.tweens.add({
      targets: body,
      x: slot.x,
      y: slot.y,
      scale: 1,
      alpha: 1,
      delay: order * 18,
      duration: 220,
      ease: 'Back.easeOut',
    });
  }
}
