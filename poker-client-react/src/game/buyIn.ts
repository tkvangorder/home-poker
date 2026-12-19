import type { GameStatus, HandPhase, HandPlayerStatus } from '../api/types'
import { BETWEEN_HANDS } from './reducer'

/**
 * Whether to ask the player to buy in, and why:
 * - `take-seat`: in the game without chips, so without a seat yet.
 * - `rebuy`: seated, but lost their last chips.
 */
export type BuyInPrompt = 'none' | 'take-seat' | 'rebuy'

const BUY_IN_OPEN: ReadonlyArray<GameStatus | null> = ['SEATING', 'ACTIVE', 'BALANCING', 'PAUSED']

export function buyInPrompt(input: {
  gameStatus: GameStatus | null
  player: { chipCount: number; tableId: string | null } | null
  tablePhase: HandPhase | null
  seatStatus: HandPlayerStatus | null
}): BuyInPrompt {
  const { gameStatus, player, tablePhase, seatStatus } = input
  if (!player || !BUY_IN_OPEN.includes(gameStatus)) return 'none'
  if (player.chipCount > 0) return 'none'
  if (player.tableId == null) return 'take-seat'
  // Mid-hand, no chips means all in: leave them be. It means busted only between hands.
  if (seatStatus === 'WAITING' || BETWEEN_HANDS.includes(tablePhase)) return 'rebuy'
  return 'none'
}

/**
 * Whether to give up the seat for a busted player who chose to watch, once their
 * table starts holding the deal for them. `sentFor` is the wait already answered.
 */
export function shouldGiveUpSeat(watching: boolean, rebuyDeadline: string | null, sentFor: string | null): boolean {
  return watching && rebuyDeadline != null && rebuyDeadline !== sentFor
}
