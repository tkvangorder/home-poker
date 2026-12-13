package org.homepoker.model.event.table;

import org.homepoker.model.event.EventMarker;
import org.homepoker.model.event.TableEvent;
import org.homepoker.model.game.Emote;

import java.time.Instant;

/**
 * A player played an emote over their own seat. Purely cosmetic: it carries no game state.
 *
 * @param seatPosition The 1-indexed seat of the player who sent it.
 * @param userId       That player's ID.
 * @param emote        Which emote to play.
 */
@EventMarker
public record PlayerEmoted(
    Instant timestamp,
    long sequenceNumber,
    String gameId,
    String tableId,
    int seatPosition,
    String userId,
    Emote emote
) implements TableEvent {
  @Override
  public PlayerEmoted withSequenceNumber(long sequenceNumber) {
    return new PlayerEmoted(timestamp, sequenceNumber, gameId, tableId, seatPosition, userId, emote);
  }
}
