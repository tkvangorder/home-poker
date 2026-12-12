package org.homepoker.model.command;

import org.homepoker.model.user.User;

/**
 * A seated player who is out of chips gives their seat up instead of rebuying. They stay in
 * the game without a seat (unlike {@link LeaveGame}); a later {@link BuyIn} seats them again.
 */
@GameCommandMarker
public record GiveUpSeat(String gameId, User user) implements GameCommand {
}
