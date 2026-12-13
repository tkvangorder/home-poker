package org.homepoker.model.command;

import org.homepoker.model.user.User;

/**
 * Command to say something to everyone in the game. Chat is game-wide: there are no
 * player-to-player or per-table messages.
 *
 * @param message The text to send. The server trims it, and rejects it when it is blank or
 *                longer than {@link #MAX_MESSAGE_LENGTH} characters.
 */
@GameCommandMarker
public record SendChatMessage(String gameId, User user, String message) implements GameCommand {

  /** The longest chat message the server accepts, in characters, after trimming. */
  public static final int MAX_MESSAGE_LENGTH = 500;
}
