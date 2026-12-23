package org.homepoker.security;

import io.jsonwebtoken.JwtException;
import org.homepoker.PokerProperties;
import org.homepoker.test.TestDataHelper;
import org.homepoker.test.TestUtils;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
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

  /** Two readers that pick different copies of a repeated claim would disagree on who the token is for. */
  @Test
  void aTokenThatNamesAClaimTwiceIsRefused() throws Exception {
    long expires = System.currentTimeMillis() / 1000 + 3600;

    assertThat(service(KEY).extractUserLoginId(signed("{\"sub\":\"fred\",\"exp\":" + expires + "}"))).isEqualTo("fred");
    assertThatThrownBy(() -> service(KEY).extractUserLoginId(
        signed("{\"sub\":\"fred\",\"sub\":\"admin\",\"exp\":" + expires + "}"))).isInstanceOf(JwtException.class);
  }

  /** A token signed with {@link #KEY} by hand, so its JSON can be anything. */
  private static String signed(String claims) throws Exception {
    Base64.Encoder encoder = Base64.getUrlEncoder().withoutPadding();
    String content = encoder.encodeToString("{\"alg\":\"HS256\"}".getBytes(StandardCharsets.UTF_8))
        + "." + encoder.encodeToString(claims.getBytes(StandardCharsets.UTF_8));
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(Base64.getDecoder().decode(KEY), "HmacSHA256"));
    return content + "." + encoder.encodeToString(mac.doFinal(content.getBytes(StandardCharsets.UTF_8)));
  }

  private static JwtTokenService service(@Nullable String key) {
    return new JwtTokenService(TestUtils.pokerProperties("admin").withSecurity(
        new PokerProperties.Security(List.of("admin"), "passcode", Duration.ofHours(4), key, List.of())));
  }
}
