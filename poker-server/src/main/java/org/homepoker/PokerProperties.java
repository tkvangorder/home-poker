package org.homepoker;

import lombok.With;
import org.jspecify.annotations.Nullable;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.util.Assert;

import java.time.Duration;
import java.util.List;

/**
 * The server's own settings: everything under {@code poker} in the application configuration.
 *
 * @param security  Who may register and administer the server, and how signed-in users are recognised.
 * @param recording The recording of hands for admin replay.
 * @param websocket The game WebSockets.
 */
@ConfigurationProperties("poker")
@With
public record PokerProperties(
    @DefaultValue Security security,
    @DefaultValue Recording recording,
    @DefaultValue Websocket websocket
) {

  /**
   * @param adminUsers         Login IDs of the server's administrators. Required.
   * @param passcode           The passcode a new user must give to register. Required.
   * @param jwtExpiration      How long a JWT token is valid.
   * @param jwtVerificationKey The secret key used to sign JWT tokens, Base64 encoded, for example from
   *                           {@code openssl rand -base64 32}. Without one the server makes a key that does not
   *                           survive a restart.
   * @param allowedOrigins     Other origins whose pages may open a game WebSocket, such as
   *                           {@code http://localhost:4200}. Pages served by this server always may, so a normal
   *                           deployment leaves this empty.
   */
  public record Security(
      List<String> adminUsers,
      String passcode,
      @DefaultValue("4h") Duration jwtExpiration,
      @Nullable String jwtVerificationKey,
      @DefaultValue List<String> allowedOrigins
  ) {

    public Security {
      Assert.notEmpty(adminUsers, "At least one admin user must be defined for the server: set POKER_SECURITY_ADMINUSERS, or use the 'local' profile for development.");
      Assert.hasText(passcode, "The registration passcode must be defined for the server: set POKER_SECURITY_PASSCODE, or use the 'local' profile for development.");
    }
  }

  /**
   * @param retention     Recorded hands are deleted after this long, and can then no longer be replayed.
   * @param queueCapacity Events that may wait to be written to the database. Once it is full, new events are not
   *                      recorded.
   */
  public record Recording(
      @DefaultValue("90d") Duration retention,
      @DefaultValue("10000") int queueCapacity
  ) {
  }

  /**
   * @param heartbeatInterval How often each socket is pinged. Must be well under the 100 seconds after which
   *                          Cloudflare closes a silent socket.
   */
  public record Websocket(
      @DefaultValue("25s") Duration heartbeatInterval
  ) {
  }
}
