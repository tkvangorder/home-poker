package org.homepoker.model.event.game;

import org.homepoker.model.event.EventMarker;
import org.homepoker.model.event.GameEvent;

import java.time.Instant;

/**
 * A seated player was marked away, or came back. A player is marked away when their action
 * timer runs out. While away they get a short action timer, and after timing out repeatedly
 * they are folded as soon as the action reaches them. They come back by acting, setting an
 * intent, buying in or sending {@code ImBack}.
 *
 * @param away {@code true} when the player was marked away, {@code false} when they returned.
 */
@EventMarker
public record PlayerAwayChanged(
    Instant timestamp,
    long sequenceNumber,
    String gameId,
    String userId,
    boolean away
) implements GameEvent {
  @Override
  public PlayerAwayChanged withSequenceNumber(long sequenceNumber) {
    return new PlayerAwayChanged(timestamp, sequenceNumber, gameId, userId, away);
  }
}
