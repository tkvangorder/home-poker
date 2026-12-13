package org.homepoker.game.table;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;

/**
 * Remembers when each key was last used, so a table can refuse the same thing again too soon.
 * In memory only and used from the game-loop thread only: a server restart forgets every
 * cooldown, which is harmless for emotes and throwables.
 */
final class Cooldowns {

  private final Map<String, Instant> readyAt = new HashMap<>();

  /**
   * How long until the key may be used again, or {@link Duration#ZERO} when it is ready.
   */
  Duration remaining(String key, Instant now) {
    Instant ready = readyAt.get(key);
    if (ready == null || !ready.isAfter(now)) {
      return Duration.ZERO;
    }
    return Duration.between(now, ready);
  }

  /** Marks the key as used now; it is ready again after the cooldown. Drops expired entries. */
  void start(String key, Instant now, Duration cooldown) {
    readyAt.values().removeIf(ready -> !ready.isAfter(now));
    readyAt.put(key, now.plus(cooldown));
  }
}
