package org.homepoker.model.command;

import org.homepoker.model.user.User;

/**
 * Asks which uploaded file is the profile picture of each player in the game. Answered with a
 * {@code ProfilePictures} user event sent only to the requesting user.
 */
@GameCommandMarker
public record GetProfilePictures(String gameId, User user) implements GameCommand {
}
