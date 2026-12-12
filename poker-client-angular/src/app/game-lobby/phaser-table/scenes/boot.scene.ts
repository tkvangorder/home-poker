import Phaser from 'phaser';
import { DISPLAY_FONT } from '../table-theme';

/** Longest we hold the table back waiting for the display font. */
const FONT_WAIT_MS = 1500;

export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  create(): void {
    // Canvas text is drawn once with whatever font is available at that moment,
    // so make sure the placard face has loaded before the table draws anything.
    let started = false;
    const start = (): void => {
      if (started) return;
      started = true;
      if (!this.sys.isActive()) return; // the game was torn down while the font loaded
      this.scene.start('PokerTableScene');
    };
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts?.load) {
      start();
      return;
    }
    fonts.load(`16px ${DISPLAY_FONT}`).then(start, start);
    this.time.delayedCall(FONT_WAIT_MS, start);
  }
}
