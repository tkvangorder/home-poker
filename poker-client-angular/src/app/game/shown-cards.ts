import { Card, CardSuit, CardValue } from '../poker/poker-models';
import { HandPhase, SeatCard } from './game-models';
import { ShownCard } from './game-events';

/** Stands in for a hole card this client has not been shown. Never drawn face up. */
export const FACE_DOWN_CARD: SeatCard = {
  card: { value: CardValue.TWO, suit: CardSuit.SPADE },
  showCard: false,
};

const HOLE_CARDS = 2;

const RANKS: Record<CardValue, string> = {
  [CardValue.TWO]: '2', [CardValue.THREE]: '3', [CardValue.FOUR]: '4', [CardValue.FIVE]: '5',
  [CardValue.SIX]: '6', [CardValue.SEVEN]: '7', [CardValue.EIGHT]: '8', [CardValue.NINE]: '9',
  [CardValue.TEN]: '10', [CardValue.JACK]: 'J', [CardValue.QUEEN]: 'Q', [CardValue.KING]: 'K',
  [CardValue.ACE]: 'A',
};

const SUITS: Record<CardSuit, string> = {
  [CardSuit.HEART]: '\u2665', [CardSuit.DIAMOND]: '\u2666', [CardSuit.CLUB]: '\u2663', [CardSuit.SPADE]: '\u2660',
};

/** "A\u2660 K\u2666", for the message log. */
export function describeCards(cards: Card[]): string {
  return cards.map((c) => `${RANKS[c.value] ?? '?'}${SUITS[c.suit] ?? ''}`).join(' ');
}

/**
 * A seat's hole cards after some were turned face up. Cards already there keep their
 * place; a seat this client knew nothing about gets face-down stand-ins for the rest.
 */
export function withCardsShown(existing: SeatCard[] | undefined, shown: ShownCard[]): SeatCard[] {
  const cards: SeatCard[] = existing ? [...existing] : [];
  while (cards.length < HOLE_CARDS) cards.push(FACE_DOWN_CARD);
  for (const s of shown) {
    if (s.cardIndex >= 0 && s.cardIndex < cards.length) {
      cards[s.cardIndex] = { card: s.card, showCard: true };
    }
  }
  return cards;
}

/**
 * Another seat's cards as a table snapshot lists them: only the face-up ones, so a seat
 * that showed one card arrives with a single entry. Pad it back to a full hand.
 */
export function padToFullHand(cards: SeatCard[]): SeatCard[] {
  const padded = [...cards];
  while (padded.length < HOLE_CARDS) padded.push(FACE_DOWN_CARD);
  return padded;
}

/**
 * Whether a player holding `cards` may still show cards by tapping them: the hand is over
 * (showdown under way, or the review period after it) and something is still face down.
 */
export function canShowCards(phase: HandPhase | null, cards: SeatCard[] | null | undefined): boolean {
  if (phase !== 'SHOWDOWN' && phase !== 'HAND_COMPLETE') return false;
  return !!cards && cards.length > 0 && cards.some((c) => !c.showCard);
}
