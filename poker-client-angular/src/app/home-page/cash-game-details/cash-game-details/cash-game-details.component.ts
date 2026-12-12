import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { CashGameService } from '../../../game/cash-game.service';
import { CashGameDetails, GameStatus } from '../../../game/game-models';
import { UserService } from '../../../user/user-service';
import { LangUtils } from '../../../lib/lang.utils';
import { StacksReportComponent } from '../../../game-lobby/stacks-report/stacks-report.component';
import { StackPlayer } from '../../../game-lobby/stacks-report/stacks-report';

@Component({
    selector: 'app-cash-game-details',
    imports: [CommonModule, StacksReportComponent],
    templateUrl: './cash-game-details.component.html'
})
export class CashGameDetailsComponent {
  private cashGameService = inject(CashGameService);
  private router = inject(Router);
  private userService = inject(UserService);

  selectedGame$ = this.cashGameService.getSelectedGame();

  formatBlinds(game: CashGameDetails): string {
    return `${LangUtils.formatCurrency(game.smallBlind)}/${LangUtils.formatCurrency(game.bigBlind)}`;
  }

  formatBuyIn(game: CashGameDetails): string {
    return LangUtils.formatCurrency(game.maxBuyIn);
  }

  get currentUserId(): string {
    return this.userService.getCurrentUser()?.id ?? '';
  }

  /** True while the stacks report for the selected game is open. */
  stacksReportOpen = false;

  /** Opens the stacks report, re-reading the game first so a game in progress shows its latest saved stacks. */
  openStacksReport(game: CashGameDetails): void {
    this.cashGameService.selectGame(game);
    this.stacksReportOpen = true;
  }

  stackPlayers(game: CashGameDetails): StackPlayer[] {
    return (game.players ?? []).map((player) => ({
      userId: player.user.id,
      displayName: player.user.alias || player.user.name || player.user.id,
      chipCount: player.chipCount ?? 0,
      buyInTotal: player.buyInTotal ?? 0,
    }));
  }

  joinGame(game: CashGameDetails): void {
    this.router.navigate(['/game', game.id]);
  }

  statusBadgeClass(status: GameStatus): string {
    switch (status) {
      case 'ACTIVE':
      case 'SEATING':
        return 'badge-success';
      case 'SCHEDULED':
        return 'badge-info';
      case 'PAUSED':
      case 'BALANCING':
        return 'badge-warning';
      case 'COMPLETED':
        return 'badge-ghost';
      default:
        return 'badge-ghost';
    }
  }

  statusLabel(status: GameStatus): string {
    return status.charAt(0) + status.slice(1).toLowerCase();
  }

  playerInitials(player: { user?: { alias?: string; name?: string } }): string {
    const name = player.user?.alias || player.user?.name || '?';
    return name.substring(0, 2).toUpperCase();
  }
}
