import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  formatAmount,
  formatBlinds,
  formatDollars,
  formatSecondary,
  loadSettings,
  parseAmountInput,
  sanitizeAmountInput,
  toAmountInput,
} from './bet-format';

describe('bet-format', () => {
  beforeEach(() => localStorage.clear());

  it('shows only dollars in dollars mode', () => {
    expect(formatAmount(1250, 50, 'DOLLARS')).toBe('$12.50');
    expect(formatSecondary(1250, 50, 'DOLLARS')).toBe('');
  });

  it('shows only big blinds in big-blind mode', () => {
    expect(formatAmount(1250, 50, 'BB')).toBe('25 BB');
    expect(formatSecondary(1250, 50, 'BB')).toBe('');
  });

  it('shows dollars with big blinds in parentheses in both mode', () => {
    expect(formatAmount(1250, 50, 'BOTH')).toBe('$12.50 (25 BB)');
    expect(formatSecondary(1250, 50, 'BOTH')).toBe('25 BB');
  });

  it('formats dollars with two decimals and thousands separators', () => {
    expect(formatDollars(50)).toBe('$0.50');
    expect(formatDollars(2500)).toBe('$25.00');
    expect(formatDollars(125050)).toBe('$1,250.50');
  });

  it('formats big blinds with at most one decimal', () => {
    expect(formatBlinds(1250, 50)).toBe('25 BB');
    expect(formatBlinds(75, 50)).toBe('1.5 BB');
    expect(formatBlinds(1000, 100)).toBe('10 BB');
  });

  it('cleans typed amounts', () => {
    expect(sanitizeAmountInput('007')).toBe('7');
    expect(sanitizeAmountInput('0')).toBe('0');
    expect(sanitizeAmountInput('.5')).toBe('0.5');
    expect(sanitizeAmountInput('1.2.3')).toBe('1.23');
    expect(sanitizeAmountInput('12.')).toBe('12.');
    expect(sanitizeAmountInput('1,250.999')).toBe('1250.99');
    expect(sanitizeAmountInput('abc')).toBe('');
  });

  it('parses typed amounts to whole cents', () => {
    expect(parseAmountInput('19.99', 100)).toBe(1999);
    expect(parseAmountInput('2.', 100)).toBe(200);
    expect(parseAmountInput('2.5', 50)).toBe(125);
    expect(parseAmountInput('', 100)).toBeNull();
  });

  it('writes amounts back as box text', () => {
    expect(toAmountInput(250, 100)).toBe('2.50');
    expect(toAmountInput(1000, 100)).toBe('10.00');
    expect(toAmountInput(125, 50)).toBe('2.5');
    expect(toAmountInput(1000, 50)).toBe('20');
  });

  it('falls back to defaults for missing or corrupt settings', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    localStorage.setItem(SETTINGS_STORAGE_KEY, '{not json');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ stepUnit: 'X', display: 'BOTH', customStepCents: -4 }));
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, display: 'BOTH' });
  });

  it('shows emotes and throwables unless the player turned them off', () => {
    localStorage.clear();
    expect(loadSettings().showAntics).toBe(true);
    // Settings saved before the choice existed keep them on.
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ stepUnit: 'SB', display: 'BB' }));
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, stepUnit: 'SB', display: 'BB', showAntics: true });
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ showAntics: false }));
    expect(loadSettings().showAntics).toBe(false);
    localStorage.clear();
  });
});
