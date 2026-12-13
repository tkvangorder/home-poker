package org.homepoker.model.event.game;

import org.homepoker.model.event.EventMarker;
import org.homepoker.model.event.GameEvent;

import java.time.Instant;

/**
 * Something a player said to everyone in the game.
 *
 * @param userId  The player who sent the message.
 * @param message The text, as typed by the player. It is untrusted input: display it as
 *                plain text only.
 */
@EventMarker
public record ChatMessage(
    Instant timestamp,
    long sequenceNumber,
    String gameId,
    String userId,
    String message
) implements GameEvent {
  @Override
  public ChatMessage withSequenceNumber(long sequenceNumber) {
    return new ChatMessage(timestamp, sequenceNumber, gameId, userId, message);
  }
}
