import Phaser from 'phaser';
import { CHIP_STACK_STEP, CHIP_TEX_H, CHIP_TEX_W, TEX } from '../textures';
import { ChipColor } from '../utils/chip-stack';

/**
 * One or more columns of stacked chips. The origin is the centre of the bottom
 * row; chips pile upwards from there.
 */
export class ChipStackView extends Phaser.GameObjects.Container {
  private images: Phaser.GameObjects.Image[] = [];
  private signature = '';
  private chipWidth = 20;
  private columns = 1;

  constructor(scene: Phaser.Scene) {
    super(scene, 0, 0);
  }

  /** Total drawn width. */
  get stackWidth(): number {
    return this.chipWidth * (1 + (this.columns - 1) * 0.92);
  }

  /** Height from the bottom chip's centre to the top of the tallest column. */
  get stackTop(): number {
    const chipH = this.chipWidth * (CHIP_TEX_H / CHIP_TEX_W);
    const tallest = Math.ceil(this.images.length / this.columns);
    return chipH / 2 + Math.max(0, tallest - 1) * chipH * CHIP_STACK_STEP;
  }

  setChips(colors: ChipColor[], chipWidth: number, perColumn = 8): void {
    const signature = `${colors.join(',')}|${chipWidth}|${perColumn}`;
    if (signature === this.signature) return;
    this.signature = signature;
    this.chipWidth = chipWidth;
    for (const img of this.images) img.destroy();
    this.images = [];

    this.columns = Math.max(1, Math.ceil(colors.length / perColumn));
    const chipH = chipWidth * (CHIP_TEX_H / CHIP_TEX_W);
    const step = chipH * CHIP_STACK_STEP;
    const colGap = chipWidth * 0.92;
    const startX = -((this.columns - 1) * colGap) / 2;
    colors.forEach((color, i) => {
      const col = Math.floor(i / perColumn);
      const row = i % perColumn;
      const img = new Phaser.GameObjects.Image(this.scene, startX + col * colGap, -row * step, TEX.chip(color));
      img.setDisplaySize(chipWidth, chipH);
      this.images.push(img);
      this.add(img);
    });
  }
}
