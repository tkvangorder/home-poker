import type { Card, CardSuit, CardValue, SeatCard, ShownCard } from '../api/types'

const VALUES: CardValue[] = [
  'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'JACK', 'QUEEN', 'KING', 'ACE',
]
/** Suit order of the card painter: clubs, diamonds, hearts, spades. */
const SUITS: CardSuit[] = ['CLUB', 'DIAMOND', 'HEART', 'SPADE']
const RANK_LABELS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']
const SUIT_SYMBOLS = ['♣', '♦', '♥', '♠']
const SUIT_NAMES = ['clubs', 'diamonds', 'hearts', 'spades']
const RANK_NAMES = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'jack', 'queen', 'king', 'ace']

/** Stands in for a hole card this client has not been shown. Never drawn face up. */
export const FACE_DOWN: SeatCard = { card: { value: 'TWO', suit: 'SPADE' }, showCard: false }

/** A card as 0..51: suit * 13 + rank, the index the table's card textures use. */
export function cardIndex(card: Card): number {
  return SUITS.indexOf(card.suit) * 13 + VALUES.indexOf(card.value)
}

export function cardParts(index: number) {
  const suit = Math.floor(index / 13)
  const rank = index % 13
  return {
    rank: RANK_LABELS[rank],
    suit: SUIT_SYMBOLS[suit],
    red: suit === 1 || suit === 2,
    label: RANK_NAMES[rank] + ' of ' + SUIT_NAMES[suit],
  }
}

export function sameCard(a: Card, b: Card): boolean {
  return a.value === b.value && a.suit === b.suit
}

/** "A♠ K♦", for the table log. */
export function describeCards(cards: Card[]): string {
  return cards
    .map((c) => {
      const { rank, suit } = cardParts(cardIndex(c))
      return rank + suit
    })
    .join(' ')
}

/**
 * Whether this client may draw a seat's card face up. Our own cards are always
 * known; anyone else's only once shown to the table. A stand-in is never known.
 */
export function isKnown(card: SeatCard, own: boolean): boolean {
  return card !== FACE_DOWN && (own || card.showCard)
}

/** A seat's hole cards after some were turned face up. Cards already there keep their place. */
export function withCardsShown(existing: SeatCard[] | undefined, shown: ShownCard[]): SeatCard[] {
  const cards = existing ? [...existing] : []
  while (cards.length < 2) cards.push(FACE_DOWN)
  for (const s of shown) {
    if (s.cardIndex >= 0 && s.cardIndex < cards.length) cards[s.cardIndex] = { card: s.card, showCard: true }
  }
  return cards
}

/** Another seat's cards as a snapshot lists them: only the face-up ones. Pad back to two. */
export function padToFullHand(cards: SeatCard[]): SeatCard[] {
  const padded = [...cards]
  while (padded.length < 2) padded.push(FACE_DOWN)
  return padded
}

const HAND_RANK_NAMES: Record<string, [string, string]> = {
  TWO: ['Two', 'Twos'],
  THREE: ['Three', 'Threes'],
  FOUR: ['Four', 'Fours'],
  FIVE: ['Five', 'Fives'],
  SIX: ['Six', 'Sixes'],
  SEVEN: ['Seven', 'Sevens'],
  EIGHT: ['Eight', 'Eights'],
  NINE: ['Nine', 'Nines'],
  TEN: ['Ten', 'Tens'],
  JACK: ['Jack', 'Jacks'],
  QUEEN: ['Queen', 'Queens'],
  KING: ['King', 'Kings'],
  ACE: ['Ace', 'Aces'],
}

/**
 * The server describes a hand as its rank and the five values that decide it, best first:
 * "PAIR : [SIX, SIX, QUEEN, JACK, TEN]". Says it the way players do: "Pair of Sixes".
 * Anything it does not recognise is returned as it came.
 */
export function handName(description: string): string {
  const match = /^([A-Z_]+)\s*:\s*\[([A-Z_,\s]*)\]$/.exec(description.trim())
  if (!match) return description
  const values = match[2].split(',').map((v) => v.trim()).filter(Boolean)
  const one = (i: number) => HAND_RANK_NAMES[values[i]]?.[0]
  const many = (i: number) => HAND_RANK_NAMES[values[i]]?.[1]
  // A five-high straight lists the ace last but the five decides it.
  const straightTop = () => (values[0] === 'ACE' && values[1] === 'FIVE' ? 'Five' : one(0))
  const named = (() => {
    switch (match[1]) {
      case 'HIGH_CARD':
        return one(0) && `${one(0)} high`
      case 'PAIR':
        return many(0) && `Pair of ${many(0)}`
      case 'TWO_PAIR':
        return many(0) && many(2) && `Two pair, ${many(0)} and ${many(2)}`
      case 'THREE_OF_A_KIND':
        return many(0) && `Three ${many(0)}`
      case 'STRAIGHT':
        return straightTop() && `Straight, ${straightTop()} high`
      case 'FLUSH':
        return one(0) && `Flush, ${one(0)} high`
      case 'FULL_HOUSE':
        return many(0) && many(3) && `Full house, ${many(0)} over ${many(3)}`
      case 'FOUR_OF_A_KIND':
        return many(0) && `Four ${many(0)}`
      case 'STRAIGHT_FLUSH':
        return values[0] === 'ACE' && values[1] === 'KING' ? 'Royal flush' : straightTop() && `Straight flush, ${straightTop()} high`
      case 'ROYAL_FLUSH':
        return 'Royal flush'
      default:
        return undefined
    }
  })()
  return named || description
}
