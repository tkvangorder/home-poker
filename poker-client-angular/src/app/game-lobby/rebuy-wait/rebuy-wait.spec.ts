import { rebuyWaitText, secondsLeft } from './rebuy-wait';

describe('secondsLeft', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');

  it('rounds up, so the count reaches 0 only when time is up', () => {
    expect(secondsLeft('2026-12-12T12:00:30Z', now)).toBe(30);
    expect(secondsLeft('2026-12-12T12:00:29.200Z', now)).toBe(30);
    expect(secondsLeft('2026-12-12T12:00:00.100Z', now)).toBe(1);
  });

  it('is 0 once the deadline has passed or cannot be read', () => {
    expect(secondsLeft('2026-12-12T11:59:59Z', now)).toBe(0);
    expect(secondsLeft('not a date', now)).toBe(0);
  });
});

describe('rebuyWaitText', () => {
  const names = new Map([['a', 'Alice'], ['b', 'Bob'], ['c', 'Cara']]);

  it('names the player the table is waiting for', () => {
    expect(rebuyWaitText(['a'], names, 'z')).toBe('Waiting for Alice to rebuy');
  });

  it('lists several players', () => {
    expect(rebuyWaitText(['a', 'b'], names, 'z')).toBe('Waiting for Alice and Bob to rebuy');
    expect(rebuyWaitText(['a', 'b', 'c'], names, 'z')).toBe('Waiting for Alice, Bob and Cara to rebuy');
  });

  it('says "you" for the person at this screen, first', () => {
    expect(rebuyWaitText(['a'], names, 'a')).toBe('Waiting for you to rebuy');
    expect(rebuyWaitText(['b', 'a'], names, 'a')).toBe('Waiting for you and Bob to rebuy');
  });

  it('falls back to the user ID for a player it has no name for', () => {
    expect(rebuyWaitText(['q'], names, 'z')).toBe('Waiting for q to rebuy');
  });
});
