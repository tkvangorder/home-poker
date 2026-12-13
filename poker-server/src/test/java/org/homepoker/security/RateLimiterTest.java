package org.homepoker.security;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

class RateLimiterTest {

  private final AtomicLong clock = new AtomicLong(Long.MAX_VALUE - 5); // nanoTime may overflow
  private final RateLimiter limiter = new RateLimiter(3, Duration.ofSeconds(10), clock::get);

  @Test
  void allowsABurstThenOnePermitPerInterval() {
    assertThat(acquire("a", 5)).isEqualTo(3);

    advance(Duration.ofSeconds(9));
    assertThat(acquire("a", 1)).isZero();
    advance(Duration.ofSeconds(1));
    assertThat(acquire("a", 2)).isEqualTo(1);
  }

  @Test
  void theAllowanceNeverGrowsPastTheBurst() {
    acquire("a", 3);
    advance(Duration.ofHours(1));
    assertThat(acquire("a", 10)).isEqualTo(3);
  }

  @Test
  void keysAreIndependentAndCanBeReset() {
    acquire("a", 3);
    assertThat(acquire("b", 1)).isEqualTo(1);
    limiter.reset("a");
    assertThat(acquire("a", 5)).isEqualTo(3);
  }

  @Test
  void madeUpKeysShareOneAllowanceOnceThereAreTooMany() {
    for (int i = 0; i < RateLimiter.MAX_KEYS; i++) {
      limiter.tryAcquire("key-" + i);
    }
    int allowed = 0;
    for (int i = 0; i < 100; i++) {
      allowed += acquire("new-" + i, 1);
    }
    assertThat(allowed).isEqualTo(3);

    // Keys that are idle make room again.
    advance(Duration.ofMinutes(1));
    assertThat(acquire("later", 5)).isEqualTo(3);
  }

  @Test
  void addressesInOneIpv6NetworkShareAnAllowance() {
    assertThat(AuthenticationRateLimiter.addressKey("2001:db8:1:2::1"))
        .isEqualTo(AuthenticationRateLimiter.addressKey("2001:db8:1:2:ffff::9"))
        .isNotEqualTo(AuthenticationRateLimiter.addressKey("2001:db8:1:3::1"));
    assertThat(AuthenticationRateLimiter.addressKey("203.0.113.7")).isEqualTo("203.0.113.7");
    assertThat(AuthenticationRateLimiter.addressKey("nonsense")).isEqualTo("nonsense");
  }

  private int acquire(String key, int times) {
    int acquired = 0;
    for (int i = 0; i < times; i++) {
      acquired += limiter.tryAcquire(key) ? 1 : 0;
    }
    return acquired;
  }

  private void advance(Duration duration) {
    clock.addAndGet(duration.toNanos());
  }
}
