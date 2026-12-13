package org.homepoker.model.command;

import org.homepoker.model.user.User;

/**
 * A seated player who was marked away (they let their action timer run out) tells the table
 * they have returned. They get the full action timer again. Acting or setting an intent has
 * the same effect; this command is for a player who is not on the clock, or who is being
 * folded without a timer and so never gets the chance to act.
 */
@GameCommandMarker
public record ImBack(String gameId, User user) implements GameCommand {
}
