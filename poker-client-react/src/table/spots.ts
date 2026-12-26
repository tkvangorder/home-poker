/**
 * Where things lie on the cloth: each seat's cards, the chips it has bet and the dealer button.
 * The bet and the button are placed around the cards, so that neither ever covers them, another
 * player's things or the board.
 */

/** A point from the ring's middle, x to the right and y up, in units where the ring is 12 wide. */
export interface Point {
  x: number
  y: number
}

/** A box in the ring, in pixels from its top left. `x` and `y` are its middle. */
export interface Box extends Point {
  width: number
  height: number
}

export interface Spot extends Point {
  /** Which edge of the thing is at `x`. A bet grows away from it as its amount gets longer. */
  align?: 'start' | 'end'
}

export interface SeatSpots {
  bet: Spot
  dealer: Spot
}

/** In the 3D view, keeps a hand inside the lip of the rail, even when the camera tips. */
export function insideRail(slot: string | undefined, { x, y }: Point, height: number): Point {
  if (height <= 12) {
    if (slot === 's1' || slot === 's8') y = -height * 0.176
    if (slot === 's0') y = -height * 0.192
    if (slot === 's3' || slot === 's6') x += Math.sign(x) * -0.12
    if (slot === 's4' || slot === 's5') y = height * 0.235
  } else {
    if (slot === 's4' || slot === 's5') y = height * 0.34
    if (slot === 's1' || slot === 's8') {
      x += slot === 's1' ? 0.42 : -0.42
      y = -height * 0.178
    }
    if (slot === 's2' || slot === 's7') y = -height * 0.094
  }
  return { x, y }
}

/**
 * @param slot The seat's place around the rail, s0 (the bottom) to s8, clockwise
 * @param hand The seat's two cards, as drawn
 * @param portrait The seat's portrait
 * @param plateBottom Where the seat's name plate ends
 * @param ring The size of the ring
 * @param betHeight The height of a bet
 * @param model Whether this is the 3D view, where the hands beside the player's own lie further in
 */
export function seatSpots(
  slot: string,
  hand: Box,
  portrait: Box,
  plateBottom: number,
  ring: { width: number; height: number },
  betHeight: number,
  model: boolean
): SeatSpots {
  const gap = ring.width * 0.007
  const half = betHeight / 2
  const button = ring.width * 0.0095
  // The seats on the right mirror those on the left.
  const right = slot === 's5' || slot === 's6' || slot === 's7' || slot === 's8'
  const inward = right ? -1 : 1
  const grow = right ? 'end' : 'start'
  const back = right ? 'start' : 'end'
  const above = hand.y - hand.height / 2 - gap - half
  const below = hand.y + hand.height / 2 + gap + half
  const inner = hand.x + inward * (hand.width / 2 + gap)
  const outer = hand.x - inward * (hand.width / 2)

  if (ring.height > ring.width) {
    // A phone has no room beside the hands for the button: it sits on the portrait's edge.
    const dealer = { x: portrait.x - portrait.width / 2, y: portrait.y }
    switch (slot) {
      // The seats at the bottom are close together: their bets lie in three rows.
      case 's2':
      case 's7':
        return { bet: { x: outer, y: above, align: grow }, dealer }
      case 's0':
        return { bet: { x: hand.x, y: above - betHeight * 1.2 }, dealer }
      case 's1':
      case 's8':
        return { bet: { x: inner, y: hand.y - hand.height * 0.1, align: grow }, dealer }
      case 's4':
      case 's5':
        // Back to back at the middle of the table, clear of the last action under the plate.
        return {
          bet: {
            x: ring.width / 2 - inward * gap * 0.6,
            y: Math.max(below, plateBottom + ring.width * 0.045 + half),
            align: back,
          },
          dealer,
        }
      default:
        return { bet: { x: outer, y: below + gap, align: grow }, dealer }
    }
  }

  switch (slot) {
    case 's0': {
      // Beside the cards, at the height the next player's cards and bet leave free.
      const y = hand.y + hand.height * (model ? 0.32 : -0.32)
      return {
        bet: { x: hand.x + hand.width / 2 + gap * 1.5, y, align: 'start' },
        dealer: { x: hand.x - hand.width / 2 - gap - button, y },
      }
    }
    case 's1':
    case 's8':
      return { bet: { x: hand.x, y: above }, dealer: { x: outer - inward * (gap + button), y: hand.y } }
    case 's2':
    case 's7':
      return {
        bet: { x: inner, y: hand.y - hand.height * 0.08, align: grow },
        dealer: { x: hand.x, y: hand.y + hand.height / 2 + gap + button },
      }
    case 's4':
    case 's5':
      return {
        bet: { x: hand.x + inward * (hand.width / 2), y: below, align: back },
        dealer: { x: outer - inward * (gap + button), y: hand.y },
      }
    default:
      return {
        bet: { x: inner, y: hand.y + hand.height * 0.28, align: grow },
        dealer: { x: hand.x, y: hand.y - hand.height / 2 - gap - button },
      }
  }
}
