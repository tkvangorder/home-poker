import { CardSuit, CardValue } from '../poker/poker-models';
import { SeatCard } from './game-models';
import { FACE_DOWN_CARD, canShowCards, describeCards, padToFullHand, withCardsShown } from './shown-cards';

const ACE = { value: CardValue.ACE, suit: CardSuit.SPADE };
const KING = { value: CardValue.KING, suit: CardSuit.DIAMOND };
const hidden = (card = ACE): SeatCard => ({ card, showCard: false });
const shown = (card = ACE): SeatCard => ({ card, showCard: true });

describe('describeCards', () => {
  it('writes rank and suit symbol', () => {
    expect(describeCards([ACE, KING, { value: CardValue.TEN, suit: CardSuit.HEART }])).toBe('A\u2660 K\u2666 10\u2665');
  });
});

describe('withCardsShown', () => {
  it('turns over only the listed card, in its own slot', () => {
    const cards = withCardsShown([FACE_DOWN_CARD, FACE_DOWN_CARD], [{ cardIndex: 1, card: KING }]);
    expect(cards).toEqual([FACE_DOWN_CARD, shown(KING)]);
  });

  it('keeps a card that was shown earlier', () => {
    const cards = withCardsShown([FACE_DOWN_CARD, shown(KING)], [
      { cardIndex: 0, card: ACE },
      { cardIndex: 1, card: KING },
    ]);
    expect(cards).toEqual([shown(ACE), shown(KING)]);
  });

  it('builds a hand for a seat it knew nothing about', () => {
    expect(withCardsShown(undefined, [{ cardIndex: 0, card: ACE }])).toEqual([shown(ACE), FACE_DOWN_CARD]);
  });

  it('marks the local player\'s own card as shown to the table', () => {
    const cards = withCardsShown([hidden(ACE), hidden(KING)], [{ cardIndex: 0, card: ACE }]);
    expect(cards).toEqual([shown(ACE), hidden(KING)]);
  });

  it('ignores an index that is not a hole card', () => {
    expect(withCardsShown([FACE_DOWN_CARD, FACE_DOWN_CARD], [{ cardIndex: 5, card: ACE }]))
      .toEqual([FACE_DOWN_CARD, FACE_DOWN_CARD]);
  });
});

describe('padToFullHand', () => {
  it('adds a face-down card beside a single shown one', () => {
    expect(padToFullHand([shown(KING)])).toEqual([shown(KING), FACE_DOWN_CARD]);
  });

  it('leaves a full hand alone', () => {
    expect(padToFullHand([shown(ACE), shown(KING)])).toEqual([shown(ACE), shown(KING)]);
  });
});

describe('canShowCards', () => {
  it('offers it during the showdown and the review after it', () => {
    expect(canShowCards('SHOWDOWN', [hidden(), hidden()])).toBe(true);
    expect(canShowCards('HAND_COMPLETE', [hidden(), hidden()])).toBe(true);
  });

  it('does not offer it while the hand is being played', () => {
    expect(canShowCards('RIVER_BETTING', [hidden(), hidden()])).toBe(false);
    expect(canShowCards(null, [hidden(), hidden()])).toBe(false);
  });

  it('still offers the other card after one is shown', () => {
    expect(canShowCards('HAND_COMPLETE', [shown(), hidden()])).toBe(true);
  });

  it('stops once everything is face up, or there are no cards', () => {
    expect(canShowCards('HAND_COMPLETE', [shown(), shown()])).toBe(false);
    expect(canShowCards('HAND_COMPLETE', null)).toBe(false);
    expect(canShowCards('HAND_COMPLETE', [])).toBe(false);
  });
});
