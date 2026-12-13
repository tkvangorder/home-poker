package org.homepoker.model.command;

import org.homepoker.model.game.Emote;
import org.homepoker.model.user.User;

/**
 * Command to play an emote over the sender's own seat, for everyone at the table to see.
 * It has no effect on the game.
 *
 * @param emote Which emote to play.
 */
@GameCommandMarker
public record SendEmote(String gameId, String tableId, User user, Emote emote) implements TableCommand {

  /** How long a player must wait after an emote before sending another, in seconds. */
  public static final int COOLDOWN_SECONDS = 2;
}
