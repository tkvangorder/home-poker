package org.homepoker.model.event.table;

import org.homepoker.model.event.EventMarker;
import org.homepoker.model.event.TableEvent;
import org.homepoker.model.game.ThrowableItem;

import java.time.Instant;

/**
 * A player threw something at another player at the same table. Purely cosmetic: it carries
 * no game state.
 *
 * @param seatPosition       The 1-indexed seat of the player who threw it.
 * @param userId             That player's ID.
 * @param targetSeatPosition The 1-indexed seat of the player it was thrown at.
 * @param targetUserId       That player's ID.
 * @param item               What was thrown.
 * @param cooldownSeconds    How long the thrower must wait before throwing this item again.
 */
@EventMarker
public record ItemThrown(
    Instant timestamp,
    long sequenceNumber,
    String gameId,
    String tableId,
    int seatPosition,
    String userId,
    int targetSeatPosition,
    String targetUserId,
    ThrowableItem item,
    int cooldownSeconds
) implements TableEvent {
  @Override
  public ItemThrown withSequenceNumber(long sequenceNumber) {
    return new ItemThrown(timestamp, sequenceNumber, gameId, tableId, seatPosition, userId,
        targetSeatPosition, targetUserId, item, cooldownSeconds);
  }
}
