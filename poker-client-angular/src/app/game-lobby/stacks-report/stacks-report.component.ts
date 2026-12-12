import { Component, EventEmitter, HostListener, Input, Output } from '@angular/core';

import { StackLine, StackPlayer, formatMoney, formatNet, stacksReport } from './stacks-report';

/**
 * Who is up and who is down: every player's stack, what they bought in for, and
 * the difference. Opened from the leaderboard during a game and from the game
 * browser for any game, finished ones too. Includes players who have left.
 */
@Component({
  selector: 'app-stacks-report',
  templateUrl: './stacks-report.component.html',
})
export class StacksReportComponent {
  @Input() players: ReadonlyArray<StackPlayer> = [];
  /** Shown under the title, e.g. the game's name when opened from the game browser. */
  @Input() subtitle = '';
  @Input() currentUserId = '';
  @Output() closed = new EventEmitter<void>();

  get lines(): StackLine[] {
    return stacksReport(this.players);
  }

  money(cents: number): string {
    return formatMoney(cents);
  }

  net(cents: number): string {
    return formatNet(cents);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }
}
