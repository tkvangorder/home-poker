package org.homepoker.model.user;

import org.homepoker.model.command.JoinGame;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class UserTest {

  /** A command that fails is written to the log, whatever the log level. */
  @Test
  void aLoggedCommandSaysWhoSentItButNotTheirPasswordOrContactDetails() {
    User user = User.builder().id("alice").password("{bcrypt}hash").email("alice@example.com")
        .name("Alice Smith").alias("Ali").phone("555-0100").role(UserRole.USER).build();

    assertThat(new JoinGame("game-1", user).toString())
        .contains("alice", "Ali")
        .doesNotContain("hash", "example.com", "555-0100", "Smith");
  }
}
