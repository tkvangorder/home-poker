package org.homepoker.test;

import org.homepoker.PokerProperties;
import org.homepoker.security.SecurityUtilities;

import java.time.Duration;
import java.util.List;

public class TestUtils {

  public static SecurityUtilities testSecurityUtilities(String... adminUsers) {
    if (adminUsers.length == 0) {
      adminUsers = new String[]{"admin"};
    }
    return new SecurityUtilities(pokerProperties(adminUsers));
  }

  /** Settings for tests without Spring, with the defaults a server has. */
  public static PokerProperties pokerProperties(String... adminUsers) {
    return new PokerProperties(
        new PokerProperties.Security(List.of(adminUsers), "1234", Duration.ofHours(4), null, List.of()),
        new PokerProperties.Recording(Duration.ofDays(90), 10_000),
        new PokerProperties.Websocket(Duration.ofSeconds(25)));
  }
}
