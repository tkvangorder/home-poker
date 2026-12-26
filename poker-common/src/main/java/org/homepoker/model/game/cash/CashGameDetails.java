package org.homepoker.model.game.cash;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Builder;
import lombok.With;
import org.homepoker.model.game.GameStatus;
import org.homepoker.model.game.GameType;
import org.homepoker.model.game.Player;
import org.homepoker.model.user.User;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.List;

/**
 * The game configuration is used to set the parameters for a given poker game.
 * <p>
 * Any signed-in user can read these, so the owner's contact details and roles are never serialized.
 *
 * @author tyler.vangorder
 */
@Builder
@With
public record CashGameDetails(
    String id,
    String name,
    GameType type,
    GameStatus status,
    @Nullable
    Instant startTime,
    Integer maxBuyIn,
    @JsonIgnoreProperties(value = {"password", "email", "phone", "roles", "locked"}, allowSetters = true)
    User owner,
    Integer smallBlind,
    @Nullable
    Integer bigBlind,
    List<Player> players) {
}

