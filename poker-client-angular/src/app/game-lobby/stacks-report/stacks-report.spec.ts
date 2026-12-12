import { TestBed } from '@angular/core/testing';

import { StacksReportComponent } from './stacks-report.component';
import { formatNet, stacksReport } from './stacks-report';

const player = (userId: string, chipCount: number, buyInTotal: number) => ({
  userId, displayName: userId, chipCount, buyInTotal, tableId: null, seatPosition: null,
});

describe('stacksReport', () => {
  it('works out winnings as chips minus buy-ins, biggest winner first', () => {
    const lines = stacksReport([player('even', 2000, 2000), player('down', 500, 4000), player('up', 5500, 2000)]);
    expect(lines.map((l) => [l.userId, l.net])).toEqual([['up', 3500], ['even', 0], ['down', -3500]]);
  });

  it('keeps a player who left with nothing, as a loss of their buy-ins', () => {
    expect(stacksReport([player('gone', 0, 2000)])[0].net).toBe(-2000);
  });

  it('signs the winnings', () => {
    expect(formatNet(1250)).toBe('+$12.50');
    expect(formatNet(-123456)).toBe('-$1,234.56');
    expect(formatNet(0)).toBe('$0.00');
  });
});

describe('StacksReportComponent', () => {
  it('shows winnings in green and losses in red', () => {
    const fixture = TestBed.createComponent(StacksReportComponent);
    fixture.componentRef.setInput('players', [player('down', 500, 4000), player('up', 5500, 2000), player('even', 100, 100)]);
    fixture.detectChanges();
    const cells = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr td:last-child'));
    expect(cells.map((c) => c.textContent?.trim())).toEqual(['+$35.00', '$0.00', '-$35.00']);
    expect(cells[0].classList).toContain('text-success');
    expect(cells[1].classList.contains('text-success') || cells[1].classList.contains('text-error')).toBe(false);
    expect(cells[2].classList).toContain('text-error');
  });
});
