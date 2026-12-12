import { buyInPrompt, BuyInPromptInput } from './buy-in-prompt';

function input(over: Partial<BuyInPromptInput> = {}): BuyInPromptInput {
  return {
    gameStatus: 'SEATING',
    player: { chipCount: 0, tableId: null },
    tablePhase: null,
    seatStatus: null,
    ...over,
  };
}

describe('buyInPrompt', () => {
  it('asks a player who joined without chips to take a seat', () => {
    expect(buyInPrompt(input())).toBe('take-seat');
  });

  it('also asks when joining a game already under way or paused', () => {
    expect(buyInPrompt(input({ gameStatus: 'ACTIVE' }))).toBe('take-seat');
    expect(buyInPrompt(input({ gameStatus: 'PAUSED' }))).toBe('take-seat');
  });

  it('does not ask while the server would reject a buy-in', () => {
    expect(buyInPrompt(input({ gameStatus: 'SCHEDULED' }))).toBe('none');
    expect(buyInPrompt(input({ gameStatus: 'BALANCING' }))).toBe('none');
    expect(buyInPrompt(input({ gameStatus: 'COMPLETED' }))).toBe('none');
    expect(buyInPrompt(input({ gameStatus: null }))).toBe('none');
  });

  it('does not ask before the player is in the game', () => {
    expect(buyInPrompt(input({ player: null }))).toBe('none');
  });

  it('does not ask a player who has chips', () => {
    expect(buyInPrompt(input({ player: { chipCount: 500, tableId: null } }))).toBe('none');
    expect(buyInPrompt(input({ player: { chipCount: 500, tableId: 't1' } }))).toBe('none');
  });

  it('leaves an all-in player alone during the hand', () => {
    expect(buyInPrompt(input({
      gameStatus: 'ACTIVE',
      player: { chipCount: 0, tableId: 't1' },
      tablePhase: 'RIVER_BETTING',
      seatStatus: 'ALL_IN',
    }))).toBe('none');
  });

  it('offers a rebuy once the hand is over and the player has nothing left', () => {
    expect(buyInPrompt(input({
      gameStatus: 'ACTIVE',
      player: { chipCount: 0, tableId: 't1' },
      tablePhase: 'HAND_COMPLETE',
      seatStatus: 'ALL_IN',
    }))).toBe('rebuy');
  });

  it('offers a rebuy to a seated player waiting without chips while others play on', () => {
    expect(buyInPrompt(input({
      gameStatus: 'ACTIVE',
      player: { chipCount: 0, tableId: 't1' },
      tablePhase: 'FLOP_BETTING',
      seatStatus: 'WAITING',
    }))).toBe('rebuy');
  });
});
