package org.homepoker.model.event.user;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.homepoker.model.event.EventMarker;
import org.homepoker.model.event.UserEvent;
import org.homepoker.model.game.GameStatus;
import org.homepoker.model.game.Player;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * The state of a game, sent to the one user who asked for it.
 *
 * @param contacts Each player's contact details by user ID, when the user is an admin. {@code null},
 *                 and left out of the JSON, for everyone else.
 */
@EventMarker
public record GameSnapshot(
    Instant timestamp,
    String userId,
    String gameId,
    String gameName,
    GameStatus status,
    Instant startTime,
    int smallBlind,
    int bigBlind,
    List<Player> players,
    List<String> tableIds,
    long gameStreamSeq,
    Map<String, Long> tableStreamSeqs,
    @Nullable @JsonInclude(JsonInclude.Include.NON_NULL) Map<String, PlayerContact> contacts
) implements UserEvent {

  /** The same snapshot as a user who is not an admin would get it. */
  public GameSnapshot withoutContacts() {
    return new GameSnapshot(timestamp, userId, gameId, gameName, status, startTime, smallBlind, bigBlind,
        players, tableIds, gameStreamSeq, tableStreamSeqs, null);
  }
}
