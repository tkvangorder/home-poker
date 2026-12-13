package org.homepoker.game.table;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

class CooldownsTest {

  private static final Instant NOW = Instant.parse("2026-12-12T12:00:00Z");
  private static final Duration TEN_SECONDS = Duration.ofSeconds(10);

  @Test
  void aKeyThatWasNeverUsedIsReady() {
    assertThat(new Cooldowns().remaining("throw:alice:TOMATO", NOW)).isEqualTo(Duration.ZERO);
  }

  @Test
  void aKeyIsNotReadyUntilItsCooldownHasPassed() {
    Cooldowns cooldowns = new Cooldowns();
    cooldowns.start("throw:alice:TOMATO", NOW, TEN_SECONDS);

    assertThat(cooldowns.remaining("throw:alice:TOMATO", NOW)).isEqualTo(TEN_SECONDS);
    assertThat(cooldowns.remaining("throw:alice:TOMATO", NOW.plusSeconds(4))).isEqualTo(Duration.ofSeconds(6));
    assertThat(cooldowns.remaining("throw:alice:TOMATO", NOW.plusSeconds(10))).isEqualTo(Duration.ZERO);
    assertThat(cooldowns.remaining("throw:alice:TOMATO", NOW.plusSeconds(11))).isEqualTo(Duration.ZERO);
  }

  @Test
  void keysAreIndependent() {
    Cooldowns cooldowns = new Cooldowns();
    cooldowns.start("throw:alice:TOMATO", NOW, TEN_SECONDS);

    assertThat(cooldowns.remaining("throw:alice:FISH", NOW)).isEqualTo(Duration.ZERO);
    assertThat(cooldowns.remaining("throw:bob:TOMATO", NOW)).isEqualTo(Duration.ZERO);
  }

  @Test
  void startingAnotherKeyKeepsCooldownsThatAreStillRunning() {
    Cooldowns cooldowns = new Cooldowns();
    cooldowns.start("throw:alice:TOMATO", NOW, TEN_SECONDS);
    cooldowns.start("throw:alice:FISH", NOW.plusSeconds(5), TEN_SECONDS);

    assertThat(cooldowns.remaining("throw:alice:TOMATO", NOW.plusSeconds(5))).isEqualTo(Duration.ofSeconds(5));
  }
}
