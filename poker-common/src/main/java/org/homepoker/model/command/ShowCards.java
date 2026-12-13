package org.homepoker.model.command;

import org.homepoker.model.user.User;
import org.jspecify.annotations.Nullable;

import java.util.List;

/**
 * Command to turn hole cards face up for the whole table during the HAND_COMPLETE review period.
 *
 * @param cardIndexes Which hole cards to show, in deal order (0 and/or 1). {@code null} or empty
 *                    shows both.
 */
@GameCommandMarker
public record ShowCards(String gameId, String tableId, User user,
                        @Nullable List<Integer> cardIndexes) implements TableCommand {
}
