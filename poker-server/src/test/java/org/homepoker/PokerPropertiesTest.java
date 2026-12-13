package org.homepoker;

import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.ApplicationContext;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.env.SystemEnvironmentPropertySource;

import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The admin list and the registration passcode must be given to a deployed server. These run
 * against the real application.yml, so a default creeping back in fails the build.
 */
class PokerPropertiesTest {

  @Test
  void theServerDoesNotStartWithoutAnAdminListAndPasscode() {
    withEnvironment(Map.of()).run(context -> assertThat(context).hasFailed());

    withEnvironment(Map.of("POKER_SECURITY_ADMINUSERS", "alice"))
        .run(context -> assertThat(context).getFailure()
            .rootCause().hasMessageContaining("POKER_SECURITY_PASSCODE"));

    withEnvironment(Map.of("POKER_SECURITY_PASSCODE", "secret"))
        .run(context -> assertThat(context).getFailure()
            .rootCause().hasMessageContaining("POKER_SECURITY_ADMINUSERS"));
  }

  @Test
  void bothAreReadFromTheEnvironment() {
    withEnvironment(Map.of("POKER_SECURITY_ADMINUSERS", "alice,bob", "POKER_SECURITY_PASSCODE", "secret"))
        .run(context -> {
          PokerProperties.Security properties = context.getBean(PokerProperties.class).security();
          assertThat(properties.adminUsers()).containsExactly("alice", "bob");
          assertThat(properties.passcode()).isEqualTo("secret");
        });
  }

  @Test
  void theJwtKeyIsReadFromTheEnvironment() {
    withEnvironment(Map.of("POKER_SECURITY_ADMINUSERS", "alice", "POKER_SECURITY_PASSCODE", "secret",
        "POKER_SECURITY_JWTVERIFICATIONKEY", "a-key"))
        .run(context -> assertThat(context.getBean(PokerProperties.class).security().jwtVerificationKey())
            .isEqualTo("a-key"));
  }

  @Test
  void theLocalProfileSuppliesDevelopmentDefaults() {
    withEnvironment(Map.of()).withPropertyValues("spring.profiles.active=local").run(context -> {
      PokerProperties.Security properties = context.getBean(PokerProperties.class).security();
      assertThat(properties.adminUsers()).containsExactly("admin");
      assertThat(properties.passcode()).isEqualTo("1234");
    });
  }

  @Test
  void everythingElseHasADefaultAndCanBeSetFromTheEnvironment() {
    Map<String, Object> required = Map.of("POKER_SECURITY_ADMINUSERS", "alice", "POKER_SECURITY_PASSCODE", "secret");
    withEnvironment(required).run(context -> {
      PokerProperties properties = context.getBean(PokerProperties.class);
      assertThat(properties.security().allowedOrigins()).isEmpty();
      assertThat(properties.recording())
          .isEqualTo(new PokerProperties.Recording(Duration.ofDays(90), 10_000));
      assertThat(properties.websocket().heartbeatInterval()).isEqualTo(Duration.ofSeconds(25));
    });

    Map<String, Object> variables = new HashMap<>(required);
    variables.put("POKER_RECORDING_RETENTION", "7d");
    variables.put("POKER_RECORDING_QUEUECAPACITY", "5");
    variables.put("POKER_WEBSOCKET_HEARTBEATINTERVAL", "10s");
    withEnvironment(variables).run(context -> {
      PokerProperties properties = context.getBean(PokerProperties.class);
      assertThat(properties.recording()).isEqualTo(new PokerProperties.Recording(Duration.ofDays(7), 5));
      assertThat(properties.websocket().heartbeatInterval()).isEqualTo(Duration.ofSeconds(10));
    });
  }

  /** At debug level the game loop logs every event, so whoever reads the log sees all the hole cards. */
  @Test
  void onlyTheLocalProfileLogsTheGameLoopInDetail() {
    Map<String, Object> required = Map.of("POKER_SECURITY_ADMINUSERS", "alice", "POKER_SECURITY_PASSCODE", "secret");
    withEnvironment(required).run(context -> assertThat(gameLogLevel(context)).isEqualTo("info"));
    withEnvironment(required).withPropertyValues("spring.profiles.active=local")
        .run(context -> assertThat(gameLogLevel(context)).isEqualTo("debug"));
  }

  /** The level of the closest logger that has one configured. */
  private static String gameLogLevel(ApplicationContext context) {
    for (String logger : List.of("org.homepoker.game.GameManager", "org.homepoker.game", "org.homepoker", "org", "ROOT")) {
      String level = context.getEnvironment().getProperty("logging.level." + logger);
      if (level != null) {
        return level;
      }
    }
    throw new AssertionError("No log level is configured");
  }

  /** A context that sees only these environment variables, not those of the machine running the test. */
  private static ApplicationContextRunner withEnvironment(Map<String, Object> variables) {
    String name = StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME;
    return new ApplicationContextRunner()
        .withInitializer(context -> context.getEnvironment().getPropertySources()
            .replace(name, new SystemEnvironmentPropertySource(name, variables)))
        .withInitializer(new ConfigDataApplicationContextInitializer())
        .withUserConfiguration(Config.class);
  }

  @EnableConfigurationProperties(PokerProperties.class)
  static class Config {
  }
}
