package org.homepoker.security;

import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.env.SystemEnvironmentPropertySource;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The admin list and the registration passcode must be given to a deployed server. These run
 * against the real application.yml, so a default creeping back in fails the build.
 */
class PokerSecurityPropertiesTest {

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
          PokerSecurityProperties properties = context.getBean(PokerSecurityProperties.class);
          assertThat(properties.getAdminUsers()).containsExactly("alice", "bob");
          assertThat(properties.getPasscode()).isEqualTo("secret");
        });
  }

  @Test
  void theJwtKeyIsReadFromTheEnvironment() {
    withEnvironment(Map.of("POKER_SECURITY_ADMINUSERS", "alice", "POKER_SECURITY_PASSCODE", "secret",
        "POKER_SECURITY_JWTVERIFICATIONKEY", "a-key"))
        .run(context -> assertThat(context.getBean(PokerSecurityProperties.class).getJwtVerificationKey())
            .isEqualTo("a-key"));
  }

  @Test
  void theLocalProfileSuppliesDevelopmentDefaults() {
    withEnvironment(Map.of()).withPropertyValues("spring.profiles.active=local").run(context -> {
      PokerSecurityProperties properties = context.getBean(PokerSecurityProperties.class);
      assertThat(properties.getAdminUsers()).containsExactly("admin");
      assertThat(properties.getPasscode()).isEqualTo("1234");
    });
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

  @EnableConfigurationProperties(PokerSecurityProperties.class)
  static class Config {
  }
}
