package org.homepoker.model.game;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Builder;
import lombok.Data;
import lombok.experimental.Accessors;
import org.homepoker.model.user.User;
import org.jspecify.annotations.Nullable;

import java.time.Instant;

/**
 * This class represents the state of a player in the game and is always linked with a user.
 *
 * @author tyler.vangorder
 */
@Data
@Accessors(fluent = true)
public final class Player {
  /**
   * Players are sent to everyone in the game (snapshots, table seats, game details), so the
   * user's contact details and roles are never serialized from here.
   * <p>
   * This is a copy of the stored user, replaced with a current one each time the player connects.
   */
  @JsonProperty
  @JsonIgnoreProperties(value = {"password", "email", "phone", "roles", "locked"}, allowSetters = true)
  private User user;
  @JsonProperty
  private PlayerStatus status;
  @JsonProperty
  private int chipCount;
  @JsonProperty
  private int buyInTotal;
  @JsonProperty
  private int reBuys;
  @JsonProperty
  private int addOns;

  @Nullable
  @JsonProperty
  private String tableId;

  /**
   * How many times in a row this player has let the action timer run out while
   * {@link PlayerStatus#AWAY}. Reset to zero when they come back. At the game's limit the
   * player is acted for as soon as the action reaches them, with no timer: checked if
   * the check is free, folded otherwise.
   */
  @JsonProperty
  private int awayTimeouts;

  /**
   * When the last active WebSocket listener for this player went away. {@code null} when
   * the player is connected. Set on the 1→0 ref-count transition in
   * {@code GameManager.handlePlayerDisconnected}; cleared on the 0→1 transition in
   * {@code handlePlayerConnected} and on every tick where the player is removed from the
   * game. Reset to {@code null} for all players when {@code GameManager} is constructed,
   * so a server restart gives everyone a fresh grace window.
   */
  @Nullable
  @JsonIgnore
  private Instant disconnectedAt;

  /**
   * The one constructor, used by the builder and by the database mapping when a stored game
   * is loaded. {@code awayTimeouts} was added after games had been stored, so a document
   * written before then has no value for it: it is taken as {@code Integer} here, because a
   * missing value for a primitive parameter fails the load, and with it server startup.
   * Give any field added later a nullable parameter with a default in the same way.
   */
  @Builder
  Player(User user, PlayerStatus status, int chipCount, int buyInTotal, int reBuys, int addOns,
         @Nullable String tableId, @Nullable Integer awayTimeouts, @Nullable Instant disconnectedAt) {
    this.user = user;
    this.status = status;
    this.chipCount = chipCount;
    this.buyInTotal = buyInTotal;
    this.reBuys = reBuys;
    this.addOns = addOns;
    this.tableId = tableId;
    this.awayTimeouts = awayTimeouts == null ? 0 : awayTimeouts;
    this.disconnectedAt = disconnectedAt;
  }

  public String userId() {
    return user.id();
  }

}
