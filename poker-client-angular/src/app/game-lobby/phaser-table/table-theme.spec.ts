import { formatChips, setChipFormat } from './table-theme';
import { computeBadgeState } from './utils/action-badge-state';
import { TableState } from '../../game/game-state.service';

describe('formatChips', () => {
  afterEach(() => setChipFormat('DOLLARS', 0));

  it('writes table amounts in dollars only by default', () => {
    expect(formatChips(1250)).toBe('$12.50');
  });

  it('writes only big blinds when the player chose big blinds', () => {
    setChipFormat('BB', 50);
    expect(formatChips(1250)).toBe('25 BB');
    expect(formatChips(75)).toBe('1.5 BB');
  });

  it('writes dollars with big blinds in parentheses when the player chose both', () => {
    setChipFormat('BOTH', 50);
    expect(formatChips(1250)).toBe('$12.50 (25 BB)');
  });

  it('falls back to dollars while the big blind is unknown', () => {
    setChipFormat('BB', 0);
    expect(formatChips(1250)).toBe('$12.50');
  });

  it('is what the action callouts use', () => {
    setChipFormat('BB', 50);
    const ts = {
      lastAction: { seatPosition: 5, action: 'bet' },
      actionSeq: 3,
      seatSummaries: new Map([[5, { status: 'ACTIVE', currentBetAmount: 150 }]]),
    } as unknown as TableState;
    expect(computeBadgeState(5, ts).line1).toBe('BET 3 BB');
  });
});
