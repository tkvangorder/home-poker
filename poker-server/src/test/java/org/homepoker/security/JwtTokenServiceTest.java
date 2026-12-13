package org.homepoker.security;

import io.jsonwebtoken.JwtException;
import org.homepoker.PokerProperties;
import org.homepoker.test.TestDataHelper;
import org.homepoker.test.TestUtils;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.Base64;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class JwtTokenServiceTest {

  /** The same form as the output of {@code openssl rand -base64 32}. */
  private static final String KEY = Base64.getEncoder().encodeToString(new byte[32]);

  @Test
  void aTokenSurvivesARestartWhenTheKeyIsSet() {
    String token = service(KEY).generateToken(TestDataHelper.fred());

    assertThat(service(KEY).extractUserLoginId(token)).isEqualTo("fred");
  }

  @Test
  void aTokenDoesNotSurviveARestartWithoutAKey() {
    for (String missing : new String[]{null, ""}) {
      String token = service(missing).generateToken(TestDataHelper.fred());

      assertThatThrownBy(() -> service(missing).extractUserLoginId(token)).isInstanceOf(JwtException.class);
    }
  }

  private static JwtTokenService service(@Nullable String key) {
    return new JwtTokenService(TestUtils.pokerProperties("admin").withSecurity(
        new PokerProperties.Security(List.of("admin"), "passcode", Duration.ofHours(4), key, List.of())));
  }
}
