package org.homepoker.user;

import org.homepoker.game.cash.CashGameService;
import org.homepoker.file.FileService;
import org.homepoker.file.UploadedFileRepository;
import org.homepoker.lib.exception.ValidationException;
import org.homepoker.model.file.UploadedFile;
import org.homepoker.model.game.GameStatus;
import org.homepoker.model.game.Player;
import org.homepoker.model.game.Seat;
import org.homepoker.model.game.Table;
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
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class UserDeletionIntegrationTest extends BaseIntegrationTest {

  // With a dot, which needs care in a stored map's keys.
  private static final String GONER = "ud.goner";

  @Autowired UserDeletionService userDeletionService;
  @Autowired UserRepository userRepository;
  @Autowired UserPictureService userPictureService;
  @Autowired UploadedFileRepository uploadedFileRepository;
  @Autowired FileService fileService;
  @Autowired CashGameService cashGameService;
  @Autowired JwtTokenService jwtTokenService;

  private User goner;
  private User owner;

  @BeforeEach
  void setUp() {
    cashGameRepository.deleteAll();
    userRepository.deleteById(GONER);
    goner = createUser(TestDataHelper.user(GONER, "password", "Goner"));
    owner = createUser(TestDataHelper.user("ud-owner", "password", "Owner"));
  }

  @AfterEach
  void tearDown() {
    cashGameRepository.findAll().forEach(game -> cashGameService.invalidateGameManagerForTest(game.id()));
    cashGameRepository.deleteAll();
  }

  @Test
  void theAccountAndFilesGoAndFinishedGamesKeepOnlyTheName() {
    userPictureService.setPicture(GONER, "image/png", new byte[]{1}, GONER);
    fileService.uploadFile(new UploadedFile(null, "image/png", new byte[]{2}, GONER), GONER);
    String played = game(owner, GameStatus.COMPLETED).id();
    String owned = game(goner, GameStatus.COMPLETED).id();

    userDeletionService.deleteUser(GONER, "admin");

    assertThat(userRepository.findById(GONER)).isEmpty();
    assertThat(userPictureService.getPictureFileIds()).doesNotContainKey(GONER);
    assertThat(uploadedFileRepository.countByUserUploadedBy(GONER)).isZero();

    CashGame game = cashGameRepository.findById(played).orElseThrow();
    assertGone(game.players().get(GONER).user());
    assertGone(game.tables().get("T1").seats().getFirst().player().user());
    assertThat(game.players().get(GONER).buyInTotal()).isEqualTo(1000);
    assertThat(game.owner().email()).isEqualTo(owner.email());
    assertGone(cashGameRepository.findById(owned).orElseThrow().owner());
  }

  @Test
  void aFinishedGameStillInMemoryDoesNotBringTheContactDetailsBack() {
    String gameId = game(owner, GameStatus.COMPLETED).id();
    var manager = cashGameService.getGameManger(gameId);

    userDeletionService.deleteUser(GONER, "admin");
    manager.saveGame();

    assertGone(cashGameRepository.findById(gameId).orElseThrow().players().get(GONER).user());
  }

  @Test
  void refusedWhileInAGameThatHasNotFinished() {
    for (GameStatus status : GameStatus.values()) {
      if (status == GameStatus.COMPLETED) continue;
      CashGame game = game(owner, status);
      assertRefused();
      cashGameRepository.deleteById(game.id());
    }
    // As an owner who is not a player.
    CashGame owned = game(goner, GameStatus.SCHEDULED);
    owned.players().clear();
    cashGameRepository.save(owned);
    assertRefused();
  }

  @Test
  void refusedWhenOnlyTheGameInMemoryHasTheUser() {
    CashGame game = game(owner, GameStatus.PAUSED);
    Player player = game.players().remove(GONER);
    game.tables().clear();
    cashGameRepository.save(game);
    cashGameService.getGameManger(game.id()).getGameForTest().addPlayer(player);

    assertRefused();
  }

  @Test
  void onlyAnAdminMayDeleteAndNotAConfiguredAdmin() {
    String adminToken = jwtTokenService.generateToken(createUser(TestDataHelper.user("admin", "password", "Admin")));

    delete(GONER, jwtTokenService.generateToken(owner)).expectStatus().isForbidden();
    delete(GONER, jwtTokenService.generateToken(goner)).expectStatus().isForbidden();
    delete("admin", adminToken).expectStatus().isBadRequest();
    assertThat(userRepository.findById(GONER)).isPresent();

    delete(GONER, adminToken).expectStatus().isOk();
    assertThat(userRepository.findById(GONER)).isEmpty();
  }

  @Test
  void anOldTokenDoesNotOpenTheAccountOfSomeoneWhoRegistersTheLoginIdAgain() {
    String oldToken = jwtTokenService.generateToken(goner);
    me(oldToken).expectStatus().isOk();

    userDeletionService.deleteUser(GONER, "admin");
    me(oldToken).expectStatus().is4xxClientError();

    User again = createUser(TestDataHelper.user(GONER, "password", "Someone else"));
    // As if they registered later than the second in which the token was issued.
    User stored = userRepository.findById(GONER).orElseThrow();
    userRepository.save(stored.withRegisteredAt(Instant.now().plusSeconds(1)));
    me(oldToken).expectStatus().is4xxClientError();

    userRepository.save(stored);
    me(jwtTokenService.generateToken(again)).expectStatus().isOk()
        .expectBody(String.class).value(body -> assertThat(body).doesNotContain("registeredAt"));
  }

  private void assertRefused() {
    assertThatThrownBy(() -> userDeletionService.deleteUser(GONER, "admin"))
        .isInstanceOf(ValidationException.class).hasMessageContaining("Deletion");
    User kept = userRepository.findById(GONER).orElseThrow();
    assertThat(kept.email()).isEqualTo(goner.email());
  }

  private static void assertGone(User user) {
    assertThat(user.id()).isEqualTo(GONER);
    assertThat(user.name()).isEqualTo("Goner");
    assertThat(user.email()).isEmpty();
    assertThat(user.phone()).isEmpty();
  }

  /** A stored game with the user as a player in a seat. */
  private CashGame game(User gameOwner, GameStatus status) {
    CashGame game = TestDataHelper.cashGame("Deletion", gameOwner);
    game.status(status);
    Player player = TestDataHelper.player(game, goner);
    game.tables().put("T1", Table.builder().id("T1").status(Table.Status.PAUSED)
        .seats(List.of(Seat.builder().status(Seat.Status.EMPTY).player(player).build())).build());
    return cashGameRepository.save(game);
  }

  private RestTestClient client() {
    return RestTestClient.bindToServer().baseUrl("http://localhost:" + serverPort).build();
  }

  private RestTestClient.ResponseSpec delete(String userId, String token) {
    return client().delete().uri("/users/{userId}", userId).headers(h -> h.setBearerAuth(token)).exchange();
  }

  private RestTestClient.ResponseSpec me(String token) {
    return client().get().uri("/users/me").headers(h -> h.setBearerAuth(token)).exchange();
  }
}
