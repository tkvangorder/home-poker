import Phaser from 'phaser';

const FELT_CENTER = '#1f8a56';
const FELT_MID = '#12633d';
const FELT_EDGE = '#07301e';
const RAIL_LIGHT = '#6b4226';
const RAIL_DARK = '#2a170d';
const RAIL_LIP = '#120a06';
const BRASS_LINE = 'rgba(233,196,106,0.55)';
const BET_LINE = 'rgba(246,239,224,0.13)';
const SHADOW_ALPHA = 0.65;
const SHADOW_BLUR = 40;
const SHADOW_DROP = 14;
const TEXTURE_KEY = 'felt-texture';
const ROOM_TEXTURE_KEY = 'room-texture';
const ROOM_TEXTURE_SIZE = 256;
const ROOM_LIT = '#3d271a';
const ROOM_MID = '#1e120c';
const ROOM_DARK = '#0a0605';

/**
 * The table itself, painted once per resize onto an offscreen canvas: a padded
 * wooden rail, a brass pinstripe, and felt lit from above so the middle of the
 * table is the brightest thing in the room.
 */
export class TableFelt {
  private image: Phaser.GameObjects.Image | null = null;
  private room: Phaser.GameObjects.Image | null = null;

  constructor(private scene: Phaser.Scene) {}

  /**
   * The room behind the table: dark, with one lamp over the middle. It is opaque
   * and fills the canvas on purpose: additive effects (glows, sparks, rays) only
   * blend correctly over opaque pixels.
   */
  drawRoom(width: number, height: number): void {
    if (!this.scene.textures.exists(ROOM_TEXTURE_KEY)) {
      const size = ROOM_TEXTURE_SIZE;
      const off = document.createElement('canvas');
      off.width = size;
      off.height = size;
      const ctx = off.getContext('2d')!;
      const g = ctx.createRadialGradient(size / 2, size * 0.44, 0, size / 2, size / 2, size * 0.72);
      g.addColorStop(0, ROOM_LIT);
      g.addColorStop(0.5, ROOM_MID);
      g.addColorStop(1, ROOM_DARK);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
      this.scene.textures.addCanvas(ROOM_TEXTURE_KEY, off);
    }
    if (!this.room) {
      this.room = this.scene.add.image(0, 0, ROOM_TEXTURE_KEY).setOrigin(0).setDepth(-1);
    }
    this.room.setDisplaySize(width, height);
  }

  draw(cx: number, cy: number, rx: number, ry: number, railWidth: number): void {
    // Room around the table for its drop shadow (blur + offset) to fade out fully.
    const pad = railWidth + SHADOW_BLUR * 2 + SHADOW_DROP;
    const w = Math.round(rx * 2 + pad * 2);
    const h = Math.round(ry * 2 + pad * 2);
    const mx = w / 2;
    const my = h / 2;

    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d')!;
    const ellipse = (erx: number, ery: number): void => {
      ctx.beginPath();
      ctx.ellipse(mx, my, erx, ery, 0, 0, Math.PI * 2);
    };

    // Shadow the whole table casts on the floor.
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${SHADOW_ALPHA})`;
    ctx.shadowBlur = SHADOW_BLUR;
    ctx.shadowOffsetY = SHADOW_DROP;
    ctx.fillStyle = RAIL_DARK;
    ellipse(rx + railWidth, ry + railWidth);
    ctx.fill();
    ctx.restore();

    // Rail: lit from above, so lighter at the top edge and dark underneath.
    const rail = ctx.createLinearGradient(0, my - ry - railWidth, 0, my + ry + railWidth);
    rail.addColorStop(0, RAIL_LIGHT);
    rail.addColorStop(0.45, RAIL_DARK);
    rail.addColorStop(1, '#1a0e08');
    ctx.fillStyle = rail;
    ellipse(rx + railWidth, ry + railWidth);
    ctx.fill();
    // Soft highlight along the crown of the rail padding.
    ctx.lineWidth = Math.max(1.5, railWidth * 0.18);
    ctx.strokeStyle = 'rgba(255,220,170,0.16)';
    ellipse(rx + railWidth * 0.62, ry + railWidth * 0.62);
    ctx.stroke();

    // Felt, lit from a lamp slightly above centre.
    const felt = ctx.createRadialGradient(mx, my - ry * 0.12, 0, mx, my, rx);
    felt.addColorStop(0, FELT_CENTER);
    felt.addColorStop(0.55, FELT_MID);
    felt.addColorStop(1, FELT_EDGE);
    ctx.save();
    ellipse(rx, ry);
    ctx.clip();
    ctx.fillStyle = felt;
    ctx.fillRect(0, 0, w, h);
    // Nap: a light speckle so the cloth doesn't read as flat plastic.
    const speckles = Math.round((w * h) / 90);
    for (let i = 0; i < speckles; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(Math.random() * w, Math.random() * h, 1, 1);
    }
    // The rail's shadow falling onto the cloth.
    const lip = ctx.createRadialGradient(mx, my, rx * 0.78, mx, my, rx);
    lip.addColorStop(0, 'rgba(0,0,0,0)');
    lip.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = lip;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // Inner lip of the rail and the brass pinstripe.
    ctx.lineWidth = 3;
    ctx.strokeStyle = RAIL_LIP;
    ellipse(rx, ry);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = BRASS_LINE;
    ellipse(rx - 5, ry - 5);
    ctx.stroke();

    // Betting line.
    const inset = Math.min(rx, ry) * 0.24;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = BET_LINE;
    ellipse(rx - inset, ry - inset);
    ctx.stroke();

    if (this.scene.textures.exists(TEXTURE_KEY)) {
      this.scene.textures.remove(TEXTURE_KEY);
    }
    this.scene.textures.addCanvas(TEXTURE_KEY, off);

    if (this.image) {
      this.image.destroy();
    }
    this.image = this.scene.add.image(cx, cy, TEXTURE_KEY).setDepth(0);
  }
}
