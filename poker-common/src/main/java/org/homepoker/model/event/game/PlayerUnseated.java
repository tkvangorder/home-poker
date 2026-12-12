package org.homepoker.model.event.game;

import org.homepoker.model.event.EventMarker;
import org.homepoker.model.event.GameEvent;

import java.time.Instant;

/**
 * Emitted when a player who ran out of chips leaves their seat: either they gave it up
 * ({@code GiveUpSeat}) or they did not rebuy before the table's rebuy deadline. They remain
 * in the game without a seat; buying in seats them again.
 *
 * @param tableId      The table the player was removed from.
 * @param seatPosition The 1-indexed seat they gave up.
 */
@EventMarker
public record PlayerUnseated(
    Instant timestamp,
    long sequenceNumber,
    String gameId,
    String userId,
    String tableId,
    int seatPosition
) implements GameEvent {
  @Override
  public PlayerUnseated withSequenceNumber(long sequenceNumber) {
    return new PlayerUnseated(timestamp, sequenceNumber, gameId, userId, tableId, seatPosition);
  }
}
