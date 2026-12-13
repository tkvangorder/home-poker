package org.homepoker.model.command;

import org.homepoker.model.game.ThrowableItem;
import org.homepoker.model.user.User;

/**
 * Command to throw something at another player seated at the same table, for everyone at the
 * table to see. It has no effect on the game.
 *
 * @param item         What to throw.
 * @param targetUserId The player it is thrown at.
 */
@GameCommandMarker
public record ThrowItem(String gameId, String tableId, User user, ThrowableItem item,
                        String targetUserId) implements TableCommand {

  /** How long a player must wait before throwing the same item again, in seconds. */
  public static final int COOLDOWN_SECONDS = 10;
}
