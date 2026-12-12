import { chipStackFor, MAX_STACK_CHIPS } from './chip-stack';

describe('chipStackFor', () => {
  it('returns no chips for zero or negative amounts', () => {
    expect(chipStackFor(0, 100)).toEqual([]);
    expect(chipStackFor(-50, 100)).toEqual([]);
  });

  it('shows a single ivory chip for less than one big blind', () => {
    expect(chipStackFor(50, 100)).toEqual(['ivory']);
  });

  it('breaks an amount into denominations, largest at the bottom', () => {
    // 32 big blinds = 25 + 5 + 1 + 1
    expect(chipStackFor(3200, 100)).toEqual(['blue', 'red', 'ivory', 'ivory']);
  });

  it('caps the stack and keeps the largest chips', () => {
    // 499 big blinds would be 4 black + 3 blue + 4 red + 4 ivory
    const chips = chipStackFor(49900, 100);
    expect(chips).toHaveLength(MAX_STACK_CHIPS);
    expect(chips.slice(0, 4)).toEqual(['black', 'black', 'black', 'black']);
  });

  it('survives a missing big blind', () => {
    expect(chipStackFor(300, 0, 3)).toEqual(['black', 'black', 'black']);
  });
});
