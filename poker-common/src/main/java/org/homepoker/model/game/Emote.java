package org.homepoker.model.game;

/**
 * The reactions a player can play over their own seat with {@code SendEmote}. The server only
 * relays the name; each client decides how to draw it. Adding one here needs a matching entry
 * in the client's emote registry, and clients ignore names they do not know.
 */
public enum Emote {
  NICE_HAND,
  LAUGH,
  TILT,
  SLEEPY,
  OUCH,
  SWEATING,
  I_SEE_YOU,
  SHIP_IT
}
