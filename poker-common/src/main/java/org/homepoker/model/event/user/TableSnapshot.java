package org.homepoker.model.event.user;

import org.homepoker.model.event.EventMarker;
import org.homepoker.model.event.UserEvent;
import org.homepoker.model.game.Table;

import java.time.Instant;
import java.util.List;

/**
 * One table as one user may see it.
 *
 * @param table          The table without other players' hidden cards and intents.
 * @param seatsWithCards 1-based positions of every seat holding hole cards, folded hands included.
 *                       Hidden cards are missing from {@code table}, so this is how a client knows
 *                       where to draw face-down cards. It never says what the cards are.
 * @param streamSeq      The resume point for the table's event stream.
 */
@EventMarker
public record TableSnapshot(
    Instant timestamp,
    String userId,
    String gameId,
    Table table,
    List<Integer> seatsWithCards,
    long streamSeq
) implements UserEvent {
}
