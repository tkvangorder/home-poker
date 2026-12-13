package org.homepoker.rest;

import org.homepoker.game.cash.CashGameConfiguration;
import org.homepoker.game.cash.CashGameService;
import org.homepoker.model.game.GameCriteria;
import org.homepoker.model.game.GameType;
import org.homepoker.model.game.cash.CashGame;
import org.homepoker.model.user.User;
import org.homepoker.security.JwtTokenService;
import org.homepoker.test.BaseIntegrationTest;
import org.homepoker.test.TestDataHelper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.client.RestTestClient;

import java.time.Instant;
import java.time.temporal.ChronoUnit;

import static org.assertj.core.api.Assertions.assertThat;

class CashGameControllerIntegrationTest extends BaseIntegrationTest {

  @Autowired JwtTokenService jwtTokenService;
  @Autowired CashGameService cashGameService;

  private RestTestClient client;
  private String ownerToken;
  private String otherToken;
  private String adminToken;
  private String gameId;

  @BeforeEach
  void setUp() {
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + serverPort).build();
    User owner = createUser(TestDataHelper.user("cg-owner", "password", "Owner"));
    ownerToken = jwtTokenService.generateToken(owner);
    otherToken = token(TestDataHelper.user("cg-other", "password", "Other"));
    // The id "admin" is in adminUsers in application-test.yml, so registering it grants the admin role.
    adminToken = token(TestDataHelper.user("admin", "password", "Admin"));
    gameId = cashGameService.createGame(TestDataHelper.cashGameDetails("Original", owner)
        .withStartTime(Instant.now().plus(1, ChronoUnit.DAYS))).id();
  }

  @AfterEach
  void cleanUp() {
    cashGameRepository.deleteAll();
  }

  @Test
  void onlyTheOwnerOrAnAdminCanUpdateAGame() {
    update(otherToken, "Hijacked").expectStatus().isForbidden();
    assertThat(game().name()).isEqualTo("Original");

    update(ownerToken, "By owner").expectStatus().isOk();
    assertThat(game().name()).isEqualTo("By owner");

    update(adminToken, "By admin").expectStatus().isOk();
    assertThat(game().name()).isEqualTo("By admin");
  }

  @Test
  void aGameKeepsItsOwnerWhenAnAdminUpdatesIt() {
    update(adminToken, "By admin").expectStatus().isOk();

    assertThat(game().owner().id()).isEqualTo("cg-owner");
    assertThat(game().players()).containsOnlyKeys("cg-owner");
  }

  @Test
  void onlyTheOwnerOrAnAdminCanDeleteAGame() {
    delete(otherToken).expectStatus().isForbidden();
    assertThat(cashGameRepository.existsById(gameId)).isTrue();

    delete(ownerToken).expectStatus().isOk();
    assertThat(cashGameRepository.existsById(gameId)).isFalse();
  }

  @Test
  void anAdminCanDeleteAnyGame() {
    delete(adminToken).expectStatus().isOk();
    assertThat(cashGameRepository.existsById(gameId)).isFalse();
  }

  @Test
  void deletingAnUnknownGameIsNotFound() {
    client.delete().uri("/cash-games/unknown")
        .headers(h -> h.setBearerAuth(adminToken))
        .exchange()
        .expectStatus().isNotFound();
  }

  @Test
  void gameDetailsNameTheOwnerAndPlayersButHideTheirContactDetails() {
    client.get().uri("/cash-games/{gameId}", gameId)
        .headers(h -> h.setBearerAuth(otherToken))
        .exchange()
        .expectStatus().isOk()
        .expectBody(String.class).value(CashGameControllerIntegrationTest::assertNoContactDetails);

    client.post().uri("/cash-games/search")
        .headers(h -> h.setBearerAuth(otherToken))
        .body(GameCriteria.builder().build())
        .exchange()
        .expectStatus().isOk()
        .expectBody(String.class).value(CashGameControllerIntegrationTest::assertNoContactDetails);
  }

  private static void assertNoContactDetails(String body) {
    assertThat(body)
        .contains("\"owner\"", "\"players\"", "cg-owner", "\"alias\":\"Owner\"")
        .doesNotContain("cg-owner@example.com", "555-555-5555", "\"email\"", "\"phone\"", "\"roles\"", "\"password\"");
  }

  private RestTestClient.ResponseSpec update(String token, String name) {
    return client.post().uri("/cash-games/{gameId}/update", gameId)
        .headers(h -> h.setBearerAuth(token))
        .body(new CashGameConfiguration(name, GameType.TEXAS_HOLDEM,
            Instant.now().plus(1, ChronoUnit.DAYS), 25, 50, 10000))
        .exchange();
  }

  private RestTestClient.ResponseSpec delete(String token) {
    return client.delete().uri("/cash-games/{gameId}", gameId)
        .headers(h -> h.setBearerAuth(token))
        .exchange();
  }

  private CashGame game() {
    return cashGameRepository.findById(gameId).orElseThrow();
  }

  private String token(User user) {
    return jwtTokenService.generateToken(createUser(user));
  }
}
