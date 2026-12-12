import { GameStatus, HandPhase } from '../../game/game-models';
import { HandPlayerStatus } from '../../game/game-events';

/**
 * Whether the person at this screen should be asked to buy in, and why:
 * - `take-seat`: they joined but have no chips, so they have no seat yet.
 * - `rebuy`: they are seated but lost their last chips and are out until they buy more.
 */
export type BuyInPrompt = 'none' | 'take-seat' | 'rebuy';

export interface BuyInPromptInput {
  gameStatus: GameStatus | null;
  /** The local player, or null if they are not (yet) in the game. */
  player: { chipCount: number; tableId: string | null } | null;
  /** Phase of the local player's table, if they are seated. */
  tablePhase: HandPhase | null;
  /** The local player's seat status at that table, if known. */
  seatStatus: HandPlayerStatus | null;
}

/** Game states in which the server accepts a buy-in. */
const BUY_IN_OPEN: ReadonlyArray<GameStatus | null> = ['SEATING', 'ACTIVE', 'PAUSED'];
/** Table phases in which no hand is being played, so zero chips means busted rather than all-in. */
const BETWEEN_HANDS: ReadonlyArray<HandPhase | null> = [null, 'WAITING_FOR_PLAYERS', 'PREDEAL', 'HAND_COMPLETE'];

/**
 * Whether to tell the server that the local player gives up their seat. True when
 * they chose "Just watch" and their table is holding the next hand for their rebuy,
 * whichever of the two came first, so nobody waits out the clock for them.
 *
 * @param rebuyDeadline when the table stops waiting for the local player, or null if it is not
 * @param sentFor the deadline of the wait we already answered, so each wait is answered once
 */
export function shouldGiveUpSeat(watching: boolean, rebuyDeadline: string | null, sentFor: string | null): boolean {
  return watching && rebuyDeadline != null && rebuyDeadline !== sentFor;
}

export function buyInPrompt(input: BuyInPromptInput): BuyInPrompt {
  const { gameStatus, player, tablePhase, seatStatus } = input;
  if (!player || !BUY_IN_OPEN.includes(gameStatus)) return 'none';
  if (player.chipCount > 0) return 'none';
  if (player.tableId == null) return 'take-seat';
  // Seated with no chips. Mid-hand that is a player who is all in, who must be
  // left alone; it only means "busted" once the hand is over or they are waiting.
  if (seatStatus === 'WAITING' || BETWEEN_HANDS.includes(tablePhase)) return 'rebuy';
  return 'none';
}
