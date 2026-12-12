import Phaser from 'phaser';

const FILL_COLOR = 0xf6efe0;
const RIM_COLOR = 0xa67c1f;
const SHADOW_ALPHA = 0.45;
const LABEL_COLOR = '#120b07';

export class DealerButton extends Phaser.GameObjects.Container {
  private circle: Phaser.GameObjects.Graphics;
  private label: Phaser.GameObjects.Text;
  private radius = 10;

  constructor(scene: Phaser.Scene) {
    super(scene, 0, 0);
    scene.add.existing(this);

    this.circle = new Phaser.GameObjects.Graphics(scene);
    this.add(this.circle);

    this.label = new Phaser.GameObjects.Text(scene, 0, 0, 'D', {
      fontSize: '12px',
      fontFamily: 'system-ui, sans-serif',
      fontStyle: 'bold',
      color: LABEL_COLOR,
      align: 'center',
    }).setOrigin(0.5);
    this.add(this.label);

    this.redraw();
    this.setVisible(false);
  }

  show(x: number, y: number): void {
    this.setPosition(x, y);
    this.setVisible(true);
  }

  hide(): void {
    this.setVisible(false);
  }

  resize(radius: number): void {
    this.radius = radius;
    this.label.setFontSize(Math.max(8, Math.round(radius * 0.9)));
    this.redraw();
  }

  private redraw(): void {
    this.circle.clear();
    this.circle.fillStyle(0x000000, SHADOW_ALPHA);
    this.circle.fillCircle(1, 2.5, this.radius);
    this.circle.fillStyle(FILL_COLOR, 1);
    this.circle.fillCircle(0, 0, this.radius);
    this.circle.lineStyle(Math.max(1.5, this.radius * 0.16), RIM_COLOR, 1);
    this.circle.strokeCircle(0, 0, this.radius - 1);
  }
}
