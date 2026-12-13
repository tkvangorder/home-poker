package org.homepoker.model.game;

/**
 * The current status of a player within the context of a game.
 *
 * @author tyler.vangorder
 */
public enum PlayerStatus {

  /**
   * Player is active and responding to game events.
   */
  ACTIVE,

  /**
   * Player is in a game but idle: they have joined and not bought in yet, or they have a
   * seat and let their action timer run out. A seated away player is still dealt in, on a
   * short action timer.
   */
  AWAY,

  /**
   * Player is in the process of buying in to the game or re-buying.
   */
  BUYING_IN,

  /**
   * Player has been eliminated from or left the game.
   */
  OUT
}
