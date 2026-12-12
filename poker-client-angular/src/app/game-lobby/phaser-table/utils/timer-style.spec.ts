import { secondsLabel, timerColor, timerLevel } from './timer-style';

describe('timerLevel', () => {
  it('is calm with most of the clock left', () => {
    expect(timerLevel(0.9, 27)).toBe('calm');
  });

  it('warns in the second half of the clock', () => {
    expect(timerLevel(0.5, 15)).toBe('warning');
  });

  it('is urgent in the last five seconds regardless of the fraction', () => {
    expect(timerLevel(0.8, 5)).toBe('urgent');
  });

  it('is urgent in the last fifth of a long clock', () => {
    expect(timerLevel(0.2, 12)).toBe('urgent');
  });

  it('maps each level to a distinct colour', () => {
    const colors = new Set([timerColor('calm'), timerColor('warning'), timerColor('urgent')]);
    expect(colors.size).toBe(3);
  });
});

describe('secondsLabel', () => {
  it('rounds up so a running clock never shows zero', () => {
    expect(secondsLabel(4200)).toBe('5');
    expect(secondsLabel(1)).toBe('1');
  });

  it('shows zero once expired', () => {
    expect(secondsLabel(0)).toBe('0');
    expect(secondsLabel(-300)).toBe('0');
  });
});
