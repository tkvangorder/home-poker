package org.homepoker.security;

import java.time.Duration;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

/**
 * Limits how often something may happen for each key (an address, a login ID, a user). A key
 * starts with a full allowance of {@code burst} permits, and gets one back every
 * {@code refillInterval}.
 * <p>
 * State is in memory, so it is per server and is forgotten on a restart. It is also bounded:
 * once {@link #MAX_KEYS} keys are active, new keys share one allowance, so a caller who makes
 * up keys can neither fill the heap nor escape the limit.
 */
public final class RateLimiter {

  static final int MAX_KEYS = 10_000;
  private static final int MAX_KEY_LENGTH = 100;
  private static final String OVERFLOW_KEY = "";

  private final long burstNanos;
  private final long refillNanos;
  private final LongSupplier nanoClock;

  /** For each key, when its allowance will be full again. A key that is already full needs no entry. */
  private final ConcurrentMap<String, Long> fullAgainAt = new ConcurrentHashMap<>();

  public RateLimiter(int burst, Duration refillInterval) {
    this(burst, refillInterval, System::nanoTime);
  }

  RateLimiter(int burst, Duration refillInterval, LongSupplier nanoClock) {
    this.refillNanos = refillInterval.toNanos();
    this.burstNanos = burst * refillNanos;
    this.nanoClock = nanoClock;
  }

  /**
   * Use one permit.
   *
   * @return false, using nothing, if the key has none left.
   */
  public boolean tryAcquire(String key) {
    long now = nanoClock.getAsLong();
    boolean[] acquired = {false};
    fullAgainAt.compute(boundedKey(key, now), (_, fullAt) -> {
      long next = (fullAt == null || fullAt - now < 0 ? now : fullAt) + refillNanos;
      if (next - now > burstNanos) {
        return fullAt;
      }
      acquired[0] = true;
      return next;
    });
    return acquired[0];
  }

  /** Give a key its full allowance back. */
  public void reset(String key) {
    fullAgainAt.remove(shorten(key));
  }

  private String boundedKey(String key, long now) {
    String shortened = shorten(key);
    if (fullAgainAt.size() < MAX_KEYS || fullAgainAt.containsKey(shortened)) {
      return shortened;
    }
    fullAgainAt.values().removeIf(fullAt -> fullAt - now <= 0);
    return fullAgainAt.size() < MAX_KEYS ? shortened : OVERFLOW_KEY;
  }

  private static String shorten(String key) {
    return key.length() <= MAX_KEY_LENGTH ? key : key.substring(0, MAX_KEY_LENGTH);
  }
}
