import Phaser from 'phaser';
import { SeatDisplay } from './seat-display';
import { TEX } from '../textures';
import { DISPLAY_FONT, PALETTE, PALETTE_CSS, prefersReducedMotion } from '../table-theme';
import { EmoteDef, Flight, Point, ThrowableDef, anticIconKey, flightPoint } from '../utils/antics';

const DEPTH = 13;
/** How long an emote sits over the avatar. */
const EMOTE_HOLD_MS = 2200;
/** How long a throwable that lands (rather than bursts) stays on the target. */
const LAND_HOLD_MS = 1300;
const WORD_HOLD_MS = 900;

/** Per flight style: how long it takes, how high it arcs (share of the distance), how often it turns. */
const FLIGHTS: Record<Flight, { ms: number; arc: number; spins: number; ease: string }> = {
  lob: { ms: 750, arc: 0.32, spins: 2, ease: 'Linear' },
  flick: { ms: 420, arc: 0.08, spins: 4, ease: 'Linear' },
  slide: { ms: 900, arc: 0, spins: 0, ease: 'Cubic.easeOut' },
};

/**
 * Plays emotes over seats and throws things between them. Everything here is decoration
 * drawn above the table: it never changes a seat's state, only rocks it for a moment.
 */
export class AnticsLayer {
  private unit = 1000;
  private readonly sparks: Phaser.GameObjects.Particles.ParticleEmitter;
  /** The emote bubble showing on each seat, so a new one replaces the old. */
  private readonly bubbles = new Map<SeatDisplay, Phaser.GameObjects.Container>();
  private aimRings: Phaser.GameObjects.Graphics[] = [];
  private aimHint: Phaser.GameObjects.Text | null = null;
  private readonly reducedMotion = prefersReducedMotion();

  constructor(private readonly scene: Phaser.Scene) {
    this.sparks = scene.add.particles(0, 0, TEX.spark, {
      speed: { min: 60, max: 260 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 350, max: 800 },
      scale: { start: 0.5, end: 0 },
      alpha: { start: 1, end: 0 },
      gravityY: 260,
      emitting: false,
    }).setDepth(DEPTH);
  }

  /** The table's layout unit, so sizes follow the canvas. */
  setUnit(unit: number): void {
    this.unit = unit;
  }

  /** An emote takes over the player's avatar for a couple of seconds. */
  playEmote(seat: SeatDisplay, emote: EmoteDef): void {
    this.dropBubble(seat);
    const avatar = seat.getAvatarCircle();
    const r = Math.max(avatar.r * 1.9, this.unit * 0.022);

    const disc = new Phaser.GameObjects.Graphics(this.scene);
    disc.fillStyle(0x000000, 0.4);
    disc.fillCircle(1, 3, r);
    disc.fillStyle(PALETTE.ivory, 1);
    disc.fillCircle(0, 0, r);
    disc.lineStyle(Math.max(2, r * 0.09), PALETTE.brass, 1);
    disc.strokeCircle(0, 0, r);
    const icon = new Phaser.GameObjects.Image(this.scene, 0, 0, anticIconKey(emote.id))
      .setDisplaySize(r * 1.25, r * 1.25)
      .setTint(PALETTE.ink);
    const bubble = this.scene.add.container(avatar.x, avatar.y, [disc, icon]).setDepth(DEPTH);
    this.bubbles.set(seat, bubble);

    this.floatWord(avatar.x, avatar.y - r * 1.5, emote.word);
    if (!this.reducedMotion) {
      bubble.setScale(0);
      this.scene.tweens.add({ targets: bubble, scale: 1, duration: 240, ease: 'Back.easeOut' });
      this.animateEmoteIcon(icon, emote, r);
      if (emote.motion === 'shake') seat.knock();
      if (emote.motion === 'rain') this.burstSparks(avatar.x, avatar.y - r, PALETTE.brassBright, 26);
    }

    this.scene.time.delayedCall(EMOTE_HOLD_MS, () => {
      if (this.bubbles.get(seat) !== bubble) return; // replaced by a newer emote
      if (this.reducedMotion) {
        this.dropBubble(seat);
        return;
      }
      this.scene.tweens.add({
        targets: bubble,
        scale: 0.3,
        alpha: 0,
        duration: 200,
        ease: 'Quad.easeIn',
        onComplete: () => {
          if (this.bubbles.get(seat) === bubble) this.dropBubble(seat);
        },
      });
    });
  }

  /** Something crosses the table from one player's avatar to another's, then hits. */
  playThrow(from: SeatDisplay, to: SeatDisplay, item: ThrowableDef): void {
    const start = from.getAvatarCircle();
    const end = to.getAvatarCircle();
    const r = Math.max(end.r * 1.15, this.unit * 0.014);

    const disc = new Phaser.GameObjects.Graphics(this.scene);
    disc.fillStyle(0x000000, 0.35);
    disc.fillCircle(1, 4, r);
    disc.fillStyle(item.color, 1);
    disc.fillCircle(0, 0, r);
    const icon = new Phaser.GameObjects.Image(this.scene, 0, 0, anticIconKey(item.id))
      .setDisplaySize(r * 1.3, r * 1.3)
      .setTint(PALETTE.ink);
    const projectile = this.scene.add.container(start.x, start.y, [disc, icon]).setDepth(DEPTH + 1);

    if (this.reducedMotion) {
      projectile.setPosition(end.x, end.y);
      this.impact(projectile, to, end, r, { ...item, impact: 'land' });
      return;
    }
    const flight = FLIGHTS[item.flight];
    const distance = Math.hypot(end.x - start.x, end.y - start.y);
    const arc = distance * flight.arc + (flight.arc > 0 ? this.unit * 0.03 : 0);
    this.scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: flight.ms,
      ease: flight.ease,
      onUpdate: (tween) => {
        const t = tween.getValue() ?? 0;
        const at = flightPoint(start, end, t, arc);
        projectile.setPosition(at.x, at.y);
        projectile.setAngle(360 * flight.spins * t);
      },
      onComplete: () => this.impact(projectile, to, end, r, item),
    });
  }

  /** While the player picks who to throw at: ring every seat they can hit and say what to do. */
  showAim(targets: SeatDisplay[], hintAt: Point, hint: string): void {
    this.clearAim();
    for (const seat of targets) {
      const plate = seat.getPlateRect();
      const pad = Math.max(4, plate.height * 0.14);
      const ring = this.scene.add.graphics().setDepth(DEPTH);
      ring.lineStyle(2.5, PALETTE.brassBright, 1);
      ring.strokeRoundedRect(
        plate.x - plate.width / 2 - pad, plate.y - plate.height / 2 - pad,
        plate.width + pad * 2, plate.height + pad * 2, plate.height / 2 + pad,
      );
      if (!this.reducedMotion) {
        this.scene.tweens.add({
          targets: ring, alpha: { from: 1, to: 0.35 }, duration: 550, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
        });
      }
      this.aimRings.push(ring);
    }
    this.aimHint = this.scene.add.text(hintAt.x, hintAt.y, hint, {
      fontFamily: DISPLAY_FONT,
      fontSize: `${Math.max(14, Math.round(this.unit * 0.016))}px`,
      color: PALETTE_CSS.brassBright,
      stroke: PALETTE_CSS.ink,
      strokeThickness: 5,
      align: 'center',
    }).setOrigin(0.5).setDepth(DEPTH + 1);
  }

  clearAim(): void {
    for (const ring of this.aimRings) {
      this.scene.tweens.killTweensOf(ring);
      ring.destroy();
    }
    this.aimRings = [];
    this.aimHint?.destroy();
    this.aimHint = null;
  }

  /** Remove every emote bubble and the aiming marks (the table went away or was muted). */
  clear(): void {
    this.clearAim();
    for (const seat of [...this.bubbles.keys()]) this.dropBubble(seat);
  }

  private dropBubble(seat: SeatDisplay): void {
    const bubble = this.bubbles.get(seat);
    if (!bubble) return;
    this.bubbles.delete(seat);
    this.scene.tweens.killTweensOf(bubble);
    for (const child of bubble.list) this.scene.tweens.killTweensOf(child);
    bubble.destroy();
  }

  private animateEmoteIcon(icon: Phaser.GameObjects.Image, emote: EmoteDef, r: number): void {
    const tweens = this.scene.tweens;
    const loop = { yoyo: true, repeat: -1, ease: 'Sine.easeInOut' };
    switch (emote.motion) {
      case 'spin':
        icon.setAngle(-200);
        tweens.add({ targets: icon, angle: 0, duration: 700, ease: 'Back.easeOut' });
        break;
      case 'hop':
      case 'rain':
        tweens.add({ targets: icon, y: -r * 0.22, angle: { from: -6, to: 8 }, duration: 200, ...loop });
        break;
      case 'shake':
        tweens.add({ targets: icon, x: { from: -r * 0.14, to: r * 0.14 }, duration: 70, ...loop });
        break;
      case 'drift':
        tweens.add({
          targets: icon, x: { from: -r * 0.16, to: r * 0.16 }, y: { from: r * 0.16, to: -r * 0.16 },
          alpha: { from: 0.35, to: 1 }, duration: 700, ...loop,
        });
        break;
      case 'beat':
        tweens.add({ targets: icon, scale: icon.scale * 1.22, duration: 300, ...loop });
        break;
      case 'drip':
        tweens.add({
          targets: icon, y: { from: -r * 0.2, to: r * 0.22 }, alpha: { from: 1, to: 0.3 },
          duration: 650, repeat: -1, ease: 'Quad.easeIn',
        });
        break;
      case 'look':
        tweens.add({ targets: icon, x: { from: -r * 0.2, to: r * 0.2 }, duration: 600, ...loop });
        break;
    }
  }

  private impact(
    projectile: Phaser.GameObjects.Container, target: SeatDisplay, at: Point, r: number, item: ThrowableDef,
  ): void {
    if (!this.scene.sys.isActive()) {
      projectile.destroy();
      return;
    }
    target.knock();
    this.floatWord(at.x, at.y - r * 2.2, item.word);

    if (item.impact === 'land') {
      projectile.setAngle(0);
      if (!this.reducedMotion) {
        projectile.setScale(1.35);
        this.scene.tweens.add({ targets: projectile, scale: 1, duration: 260, ease: 'Bounce.easeOut' });
      }
      this.scene.tweens.add({
        targets: projectile,
        alpha: 0,
        delay: LAND_HOLD_MS,
        duration: 300,
        onComplete: () => projectile.destroy(),
      });
      return;
    }

    projectile.destroy();
    this.burstSparks(at.x, at.y, item.color, 22);
    if (item.impact === 'splat') {
      // A blob that lands, then runs down the nameplate.
      const blob = this.scene.add.graphics({ x: at.x, y: at.y }).setDepth(DEPTH);
      blob.fillStyle(item.color, 1);
      blob.fillCircle(0, 0, r * 1.25);
      blob.fillCircle(-r * 0.9, r * 0.4, r * 0.5);
      blob.fillCircle(r * 0.8, -r * 0.5, r * 0.45);
      blob.setScale(0.3);
      this.scene.tweens.add({ targets: blob, scale: 1, duration: 160, ease: 'Back.easeOut' });
      this.scene.tweens.add({
        targets: blob,
        scaleY: 1.6,
        y: at.y + r * 0.9,
        alpha: 0,
        delay: 500,
        duration: 900,
        ease: 'Quad.easeIn',
        onComplete: () => blob.destroy(),
      });
    } else {
      const ring = this.scene.add.graphics({ x: at.x, y: at.y }).setDepth(DEPTH);
      ring.lineStyle(Math.max(3, r * 0.3), item.color, 1);
      ring.strokeCircle(0, 0, r);
      ring.setScale(0.4);
      this.scene.tweens.add({
        targets: ring,
        scale: 3,
        alpha: 0,
        duration: 520,
        ease: 'Quad.easeOut',
        onComplete: () => ring.destroy(),
      });
    }
  }

  private burstSparks(x: number, y: number, color: number, count: number): void {
    if (this.reducedMotion) return;
    this.sparks.setParticleTint(color);
    this.sparks.explode(count, x, y);
  }

  /** A word in the placard face that pops over a seat and drifts up as it fades. */
  private floatWord(x: number, y: number, word: string): void {
    const size = Math.max(14, Math.round(this.unit * 0.017));
    const top = Math.max(size, y);
    const text = this.scene.add.text(x, top, word, {
      fontFamily: DISPLAY_FONT,
      fontSize: `${size}px`,
      color: PALETTE_CSS.brassBright,
      stroke: PALETTE_CSS.ink,
      strokeThickness: 5,
    }).setOrigin(0.5).setDepth(DEPTH + 2);
    // Keep the whole word on the canvas for seats near its edges.
    const half = text.width / 2 + 4;
    text.setX(Phaser.Math.Clamp(x, half, Math.max(half, this.scene.scale.width - half)));
    if (this.reducedMotion) {
      this.scene.time.delayedCall(WORD_HOLD_MS + 600, () => text.destroy());
      return;
    }
    text.setScale(0.5);
    this.scene.tweens.add({ targets: text, scale: 1, duration: 200, ease: 'Back.easeOut' });
    this.scene.tweens.add({
      targets: text,
      y: top - size * 0.9,
      alpha: 0,
      delay: WORD_HOLD_MS,
      duration: 500,
      ease: 'Quad.easeIn',
      onComplete: () => text.destroy(),
    });
  }
}
