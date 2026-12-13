package org.homepoker.model.game;

/**
 * The things a player can throw at another player with {@code ThrowItem}. The server only
 * relays the name; each client decides how to draw the flight and the impact. Adding one here
 * needs a matching entry in the client's throwable registry, and clients ignore names they do
 * not know.
 */
public enum ThrowableItem {
  TOMATO,
  FISH,
  HORSESHOE,
  TISSUES,
  CHIP,
  BEER,
  SNOWBALL,
  ROSE
}
