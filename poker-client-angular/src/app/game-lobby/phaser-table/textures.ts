import Phaser from 'phaser';
import { ChipColor } from './utils/chip-stack';
import { EMOTES, THROWABLES, anticIconKey } from './utils/antics';

/** Keys of the textures generated at scene start. All are drawn white-on-clear where tinting is expected. */
export const TEX = {
  /** Soft round falloff; stretch and tint for glows. */
  glow: 'fx-glow',
  /** Tiny soft dot for sparks. */
  spark: 'fx-spark',
  /** Fan of light rays for the winner burst. */
  rays: 'fx-rays',
  /** Small rectangle for confetti. */
  confetti: 'fx-confetti',
  chip: (color: ChipColor): string => `chip-${color}`,
} as const;

/** Chip texture size in pixels. The top face is an ellipse; CHIP_THICKNESS is the visible edge below it. */
export const CHIP_TEX_W = 64;
export const CHIP_TEX_H = 46;
/** Share of the chip's drawn height that one chip adds to a stack. */
export const CHIP_STACK_STEP = 0.2;

const CHIP_FACES: Record<ChipColor, { face: string; edge: string; inlay: string }> = {
  ivory: { face: '#f3ead6', edge: '#b9ad92', inlay: '#2f6fb3' },
  red: { face: '#c8102e', edge: '#7d0a1c', inlay: '#f6efe0' },
  blue: { face: '#2456a6', edge: '#143366', inlay: '#f6efe0' },
  black: { face: '#26221f', edge: '#0c0a09', inlay: '#e9c46a' },
  gold: { face: '#e9c46a', edge: '#a67c1f', inlay: '#26221f' },
};

function canvas(w: number, h: number): { el: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  return { el, ctx: el.getContext('2d')! };
}

function drawChip(color: ChipColor): HTMLCanvasElement {
  const { el, ctx } = canvas(CHIP_TEX_W, CHIP_TEX_H);
  const c = CHIP_FACES[color];
  const cx = CHIP_TEX_W / 2;
  const rx = 30;
  const ry = 17;
  const topY = ry + 1;
  const thickness = 9;

  // Edge: the same ellipse dropped by the chip's thickness, joined by straight sides.
  ctx.fillStyle = c.edge;
  ctx.beginPath();
  ctx.ellipse(cx, topY + thickness, rx, ry, 0, 0, Math.PI);
  ctx.lineTo(cx - rx, topY);
  ctx.lineTo(cx + rx, topY);
  ctx.closePath();
  ctx.fill();
  // Inlay stripes showing on the edge.
  ctx.save();
  ctx.clip();
  ctx.fillStyle = c.inlay;
  for (const x of [cx - 22, cx - 4, cx + 15]) ctx.fillRect(x, topY, 7, ry + thickness + 2);
  ctx.restore();

  // Top face.
  ctx.fillStyle = c.face;
  ctx.beginPath();
  ctx.ellipse(cx, topY, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = c.inlay;
  ctx.lineWidth = 6;
  ctx.setLineDash([9, 12]);
  ctx.beginPath();
  ctx.ellipse(cx, topY, rx - 3, ry - 2, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(cx, topY, rx - 11, ry - 6.5, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(cx, topY, rx - 0.5, ry - 0.5, 0, 0, Math.PI * 2);
  ctx.stroke();
  return el;
}

function drawGlow(size: number, stops: Array<[number, number]>): HTMLCanvasElement {
  const { el, ctx } = canvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, alpha] of stops) g.addColorStop(at, `rgba(255,255,255,${alpha})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return el;
}

function drawRays(size: number, count: number): HTMLCanvasElement {
  const { el, ctx } = canvas(size, size);
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  const half = Math.PI / count / 2;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, c, a - half, a + half);
    ctx.closePath();
    ctx.fill();
  }
  return el;
}

/** Icon texture size in pixels; the paths are authored in a 24 x 24 box. */
const ICON_TEX = 96;

/** An emote or throwable icon: its SVG path stroked in white, ready to tint. */
function drawIcon(path: string): HTMLCanvasElement {
  const { el, ctx } = canvas(ICON_TEX, ICON_TEX);
  ctx.scale(ICON_TEX / 24, ICON_TEX / 24);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(path));
  return el;
}

/** Generate the shared textures once per game. Safe to call again (e.g. after a scene restart). */
export function ensureTextures(scene: Phaser.Scene): void {
  const tm = scene.textures;
  const add = (key: string, make: () => HTMLCanvasElement): void => {
    if (!tm.exists(key)) tm.addCanvas(key, make());
  };
  // Fades to nothing well inside the texture edge, so a stretched glow never shows its box.
  add(TEX.glow, () => drawGlow(256, [[0, 1], [0.3, 0.55], [0.6, 0.16], [0.88, 0], [1, 0]]));
  add(TEX.spark, () => drawGlow(24, [[0, 1], [0.4, 0.8], [0.9, 0], [1, 0]]));
  add(TEX.rays, () => drawRays(512, 14));
  add(TEX.confetti, () => {
    const { el, ctx } = canvas(10, 6);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 10, 6);
    return el;
  });
  for (const color of Object.keys(CHIP_FACES) as ChipColor[]) {
    add(TEX.chip(color), () => drawChip(color));
  }
  for (const antic of [...EMOTES, ...THROWABLES]) {
    add(anticIconKey(antic.id), () => drawIcon(antic.icon));
  }
}
