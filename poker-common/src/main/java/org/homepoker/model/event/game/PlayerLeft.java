package org.homepoker.model.event.game;

import org.homepoker.model.event.EventMarker;
import org.homepoker.model.event.GameEvent;
import org.jspecify.annotations.Nullable;

import java.time.Instant;

/**
 * A player is gone from the game, and from their seat if they had one. They left
 * ({@code LeaveGame}) or were removed after the disconnect grace period. A player who goes
 * in the middle of a hand keeps their seat until that hand is complete, so this event is
 * emitted then, not when they asked to leave.
 *
 * @param tableId      The table the player was seated at, or {@code null} if they had no seat.
 * @param seatPosition The 1-indexed seat they vacated, or {@code null} if they had no seat.
 */
@EventMarker
public record PlayerLeft(
    Instant timestamp,
    long sequenceNumber,
    String gameId,
    String userId,
    @Nullable String tableId,
    @Nullable Integer seatPosition
) implements GameEvent {
  @Override
  public PlayerLeft withSequenceNumber(long sequenceNumber) {
    return new PlayerLeft(timestamp, sequenceNumber, gameId, userId, tableId, seatPosition);
  }
}
