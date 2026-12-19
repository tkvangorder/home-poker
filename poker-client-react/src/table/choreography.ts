/**
 * Works out which cards on the table just arrived or just turned over, so the 3D
 * scene can deal them from the deck in order and the room audio can follow along.
 * It compares the cards on screen now with the ones on screen last time, which
 * keeps it independent of which events (or snapshot) put them there.
 */

export interface CardSlot {
  /** Stable per place: `s3-0` for seat 3's first card, `b2` for the third board card. */
  key: string
  /** Face index 0..51, or null for a card drawn face down. */
  value: number | null
  /** 1-indexed seat for a hole card; null for the board. */
  seat: number | null
  /** Card number within the seat (0, 1) or the board (0..4). */
  index: number
}

export type MotionKind = 'slide' | 'flip'

export interface Motion {
  motion: MotionKind
  order: number
}

export interface Choreography {
  /** Changes each time a new batch of motions starts. */
  epoch: number
  motions: Record<string, Motion>
  /** Stereo pan of each motion, in order: where its sound comes from. */
  pans: number[]
  /** Pacing for this batch. */
  kind: 'deal' | 'board' | 'reveal' | 'none'
}

export interface ChoreographyInput {
  slots: CardSlot[]
  /** Order around the table from the seat after the dealer: deal order. */
  dealOrder: (seat: number) => number
  /** Stereo position of a seat, -1 (left) to 1 (right). */
  pan: (seat: number) => number
}

/** Remembers the previous call; give it the same slots again and it answers the same. */
export class Choreographer {
  private signature = ''
  private known: Record<string, number | null> | null = null
  private result: Choreography = { epoch: 0, motions: {}, pans: [], kind: 'none' }

  update({ slots, dealOrder, pan }: ChoreographyInput): Choreography {
    const signature = slots.map((s) => s.key + ':' + (s.value ?? 'x')).join(',')
    if (signature === this.signature) return this.result
    this.signature = signature
    const previous = this.known
    this.known = Object.fromEntries(slots.map((s) => [s.key, s.value]))
    // The very first look at a table: deal what is there, so a seat taken mid-hand still sees the cards go out.
    const before = previous ?? {}

    const dealt = slots.filter((s) => s.seat != null && !(s.key in before))
    const board = slots.filter((s) => s.seat == null && !(s.key in before))
    const turned = slots.filter((s) => s.key in before && before[s.key] == null && s.value != null)
    if (!dealt.length && !board.length && !turned.length) {
      // Nothing new: cards that left or settled keep no motion.
      this.result = { ...this.result, motions: {}, pans: [], kind: 'none' }
      return this.result
    }

    const motions: Record<string, Motion> = {}
    const pans: number[] = []
    const add = (slot: CardSlot, motion: MotionKind, panValue: number) => {
      motions[slot.key] = { motion, order: pans.push(panValue) - 1 }
    }
    // Hole cards go out one at a time around the table, twice.
    dealt
      .sort((a, b) => a.index - b.index || dealOrder(a.seat!) - dealOrder(b.seat!))
      .forEach((s) => add(s, 'slide', pan(s.seat!)))
    board.sort((a, b) => a.index - b.index).forEach((s) => add(s, 'slide', (s.index - 2) * 0.18))
    // Both cards of a hand turn over together.
    const seats = [...new Set(turned.map((s) => s.seat!))].sort((a, b) => dealOrder(a) - dealOrder(b))
    for (const seat of seats) {
      const order = pans.push(pan(seat)) - 1
      for (const s of turned.filter((t) => t.seat === seat)) motions[s.key] = { motion: 'flip', order }
    }

    this.result = {
      epoch: this.result.epoch + 1,
      motions,
      pans,
      kind: dealt.length ? 'deal' : board.length ? 'board' : 'reveal',
    }
    return this.result
  }
}

/** Seconds between one card and the next, and for each card's flight. */
export function pacing(kind: Choreography['kind'], reduced: boolean) {
  if (reduced) return { spacing: 0, duration: 0 }
  return {
    spacing: kind === 'deal' ? 0.088 : kind === 'board' ? 0.15 : 0.3,
    duration: 0.39,
  }
}
