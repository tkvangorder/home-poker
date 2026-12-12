package org.homepoker.model.event.table;

import org.homepoker.model.event.EventMarker;
import org.homepoker.model.event.TableEvent;

import java.time.Instant;
import java.util.List;

/**
 * Emitted when a table holds the next deal because one or more seated players are out of
 * chips. The table stays in {@code PREDEAL} until every listed player has bought in or
 * {@code deadline} passes, at which point those still without chips lose their seats
 * (see {@link org.homepoker.model.event.game.PlayerUnseated}).
 *
 * @param userIds  The seated players the table is waiting on.
 * @param deadline When the wait ends.
 */
@EventMarker
public record WaitingForRebuys(
    Instant timestamp,
    long sequenceNumber,
    String gameId,
    String tableId,
    List<String> userIds,
    Instant deadline
) implements TableEvent {
  @Override
  public WaitingForRebuys withSequenceNumber(long sequenceNumber) {
    return new WaitingForRebuys(timestamp, sequenceNumber, gameId, tableId, userIds, deadline);
  }
}
