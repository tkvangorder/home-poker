import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';

import { CashGameDetailsComponent } from './cash-game-details.component';
import { CashGameService } from '../../../game/cash-game.service';
import { CashGameDetails, Player } from '../../../game/game-models';
import { UserService } from '../../../user/user-service';

const player = (id: string, chipCount: number, buyInTotal: number, status = 'ACTIVE') =>
  ({ user: { id, alias: id.toUpperCase() }, status, chipCount, buyInTotal, reBuys: 0, addOns: 0, tableId: null }) as unknown as Player;

describe('CashGameDetailsComponent stacks report', () => {
  const game = {
    id: 'g1', name: 'Friday night', status: 'COMPLETED', smallBlind: 25, bigBlind: 50, maxBuyIn: 10000,
    owner: { id: 'host', alias: 'Host' },
    players: [player('ann', 500, 4000, 'OUT'), player('bob', 7500, 4000)],
  } as unknown as CashGameDetails;
  const selected$ = new BehaviorSubject<CashGameDetails | null>(game);
  const selectGame = jest.fn();

  function create() {
    TestBed.configureTestingModule({
      imports: [CashGameDetailsComponent],
      providers: [
        { provide: CashGameService, useValue: { getSelectedGame: () => selected$, selectGame } },
        { provide: UserService, useValue: { getCurrentUser: () => ({ id: 'bob' }) } },
      ],
    });
    const fixture = TestBed.createComponent(CashGameDetailsComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('opens for a completed game, re-reads it, and lists everyone including a player who left', () => {
    const fixture = create();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('app-stacks-report')).toBeNull();

    const button = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('Stacks Report'))!;
    button.click();
    fixture.detectChanges();

    expect(selectGame).toHaveBeenCalledWith(game);
    const rows = Array.from(root.querySelectorAll('app-stacks-report tbody tr')).map((r) =>
      Array.from(r.querySelectorAll('td')).map((c) => c.textContent?.replace(/\s+/g, ' ').trim()));
    expect(rows).toEqual([
      ['BOB You', '$75.00', '$40.00', '+$35.00'],
      ['ANN', '$5.00', '$40.00', '-$35.00'],
    ]);
    expect(root.querySelector('app-stacks-report')!.textContent).toContain('Friday night');
  });
});
