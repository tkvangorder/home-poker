package org.homepoker.model.event.table;

import org.homepoker.model.event.EventMarker;
import org.homepoker.model.event.TableEvent;
import org.homepoker.model.poker.Card;

import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.List;

/**
 * Hole cards were turned face up for the whole table: either the showdown showed a live
 * hand in its turn, or a player chose to show one or both cards
 * ({@link org.homepoker.model.command.ShowCards}).
 * <p>
 * Only cards the player has chosen to show are ever included; a card they keep face down
 * is absent, not blanked.
 *
 * @param seatPosition The seat position of the player showing
 * @param userId The user ID of the player showing
 * @param cards Every card this seat has face up now, including any shown earlier in the hand
 * @param handDescription The player's best hand, when the showdown showed it; {@code null}
 *                        when the player showed cards by choice
 */
@EventMarker
public record CardsShown(
    Instant timestamp,
    long sequenceNumber,
    String gameId,
    String tableId,
    int seatPosition,
    String userId,
    List<ShownCard> cards,
    @Nullable String handDescription
) implements TableEvent {

  /**
   * One face-up hole card.
   * @param cardIndex Which of the player's hole cards this is, in deal order (0 or 1)
   * @param card The card
   */
  public record ShownCard(int cardIndex, Card card) {
  }

  @Override
  public CardsShown withSequenceNumber(long sequenceNumber) {
    return new CardsShown(timestamp, sequenceNumber, gameId, tableId, seatPosition, userId, cards,
        handDescription);
  }
}
