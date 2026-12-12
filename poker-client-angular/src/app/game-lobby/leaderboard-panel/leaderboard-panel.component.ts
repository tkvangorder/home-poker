import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PlayerState } from '../../game/game-state.service';
import { LangUtils } from '../../lib/lang.utils';
import { StacksReportComponent } from '../stacks-report/stacks-report.component';

@Component({
  selector: 'app-leaderboard-panel',
  imports: [CommonModule, StacksReportComponent],
  templateUrl: './leaderboard-panel.component.html',
})
export class LeaderboardPanelComponent {
  @Input() players: PlayerState[] = [];
  @Input() currentUserId: string = '';
  /** Mark players who have no seat. Off for final standings, where seats no longer mean anything. */
  @Input() showSeating = true;

  /** True while the stacks report (chips, buy-ins and winnings for everyone) is open. */
  stacksReportOpen = false;

  formatChips(cents: number): string {
    return LangUtils.formatCurrency(cents);
  }
}
