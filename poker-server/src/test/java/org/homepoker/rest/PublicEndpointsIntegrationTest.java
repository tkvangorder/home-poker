package org.homepoker.rest;

import org.homepoker.model.user.RegisterUserRequest;
import org.homepoker.model.user.UserLogin;
import org.homepoker.test.BaseIntegrationTest;
import org.homepoker.test.TestDataHelper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.client.RestTestClient;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * What someone who is not signed in can do. Rate limits are kept per address and last for the
 * whole test run, so each test comes from addresses of its own, given as Cloudflare would.
 */
class PublicEndpointsIntegrationTest extends BaseIntegrationTest {

  private RestTestClient client;

  @BeforeEach
  void setUp() {
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + serverPort).build();
  }

  @Test
  void loginAttemptsAreLimitedByAddress() {
    for (int i = 0; i < 20; i++) {
      login("203.0.113.1", "nobody-" + i, "wrong").expectStatus().isUnauthorized();
    }
    login("203.0.113.1", "nobody", "wrong").expectStatus().isEqualTo(429);
    login("203.0.113.2", "nobody", "wrong").expectStatus().isUnauthorized();
  }

  @Test
  void failedLoginsAreLimitedByAccountWhereverTheyComeFrom() {
    createUser(TestDataHelper.user("pub-victim", "password", "Victim"));
    for (int i = 0; i < 10; i++) {
      login("203.0.113." + (10 + i), "pub-victim", "wrong").expectStatus().isUnauthorized();
    }
    login("203.0.113.30", "pub-victim", "wrong").expectStatus().isEqualTo(429);
  }

  @Test
  void successfulLoginsDoNotCountAgainstTheAccount() {
    createUser(TestDataHelper.user("pub-regular", "password", "Regular"));
    for (int i = 0; i < 15; i++) {
      login("203.0.113.40", "pub-regular", "password").expectStatus().isOk();
    }
  }

  @Test
  void registrationAttemptsAreLimitedByAddress() {
    for (int i = 0; i < 10; i++) {
      register("203.0.113.50").expectStatus().isForbidden();
    }
    register("203.0.113.50").expectStatus().isEqualTo(429);
    register("203.0.113.51").expectStatus().isForbidden();
  }

  @Test
  void aBadTokenIsTreatedAsNoToken() {
    client.get().uri("/users/pictures").headers(h -> h.setBearerAuth("not-a-token"))
        .exchange().expectStatus().isForbidden();

    // So a stale token does not get in the way of signing in again.
    createUser(TestDataHelper.user("pub-stale", "password", "Stale"));
    client.post().uri("/auth/login")
        .headers(h -> h.setBearerAuth("not-a-token"))
        .header("CF-Connecting-IP", "203.0.113.60")
        .body(new UserLogin("pub-stale", "password"))
        .exchange().expectStatus().isOk();
  }

  @Test
  void theApiDocsAreOffUnlessTurnedOn() {
    client.get().uri("/v3/api-docs").exchange().expectStatus().isNotFound();
    client.get().uri("/swagger-ui/index.html").exchange().expectStatus().isNotFound();
  }

  @Test
  void badRequestsSayLittleAndAreTheCallersFault() {
    client.get().uri("/auth/login").exchange()
        .expectStatus().isEqualTo(405)
        .expectBody(String.class).value(body -> assertThat(body).contains("Method Not Allowed"));

    client.post().uri("/auth/login").contentType(MediaType.APPLICATION_JSON).body("{not json")
        .exchange()
        .expectStatus().isBadRequest()
        .expectBody(String.class).value(body -> assertThat(body)
            .contains("could not be read").doesNotContain("jackson", "Unexpected character"));
  }

  private RestTestClient.ResponseSpec login(String address, String loginId, String password) {
    return client.post().uri("/auth/login")
        .header("CF-Connecting-IP", address)
        .body(new UserLogin(loginId, password))
        .exchange();
  }

  private RestTestClient.ResponseSpec register(String address) {
    String id = "pub-" + UUID.randomUUID();
    return client.post().uri("/auth/register")
        .header("CF-Connecting-IP", address)
        .body(RegisterUserRequest.builder()
            .loginId(id).password("password").name(id).alias(id).phone("555").email(id + "@example.com")
            .serverPasscode("wrong").build())
        .exchange();
  }
}
