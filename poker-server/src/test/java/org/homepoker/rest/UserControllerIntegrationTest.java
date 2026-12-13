package org.homepoker.rest;

import org.homepoker.model.user.User;
import org.homepoker.model.user.UserInformationUpdate;
import org.homepoker.model.user.UserPasswordChangeRequest;
import org.homepoker.security.JwtTokenService;
import org.homepoker.security.SecurityUtilities;
import org.homepoker.test.BaseIntegrationTest;
import org.homepoker.test.TestDataHelper;
import org.homepoker.user.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.client.RestTestClient;

import static org.assertj.core.api.Assertions.assertThat;

class UserControllerIntegrationTest extends BaseIntegrationTest {

  @Autowired JwtTokenService jwtTokenService;
  @Autowired UserRepository userRepository;
  @Autowired SecurityUtilities securityUtilities;

  private RestTestClient client;
  private String aliceToken;
  private String adminToken;

  @BeforeEach
  void setUp() {
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + serverPort).build();
    userRepository.deleteById("uc-alice");
    userRepository.deleteById("uc-bob");
    aliceToken = token(TestDataHelper.user("uc-alice", "password", "Alice"));
    token(TestDataHelper.user("uc-bob", "password", "Bob"));
    // The id "admin" is in adminUsers in application-test.yml, so registering it grants the admin role.
    adminToken = token(TestDataHelper.user("admin", "password", "Admin"));
  }

  @Test
  void aUserCanUpdateTheirOwnProfile() {
    update("uc-alice", aliceToken, "uc-alice").expectStatus().isOk();

    assertThat(userManager.getUser("uc-alice").name()).isEqualTo("Changed");
  }

  @Test
  void aUserCannotUpdateSomeoneElsesProfileWhateverTheBodySays() {
    update("uc-bob", aliceToken, "uc-alice").expectStatus().isForbidden();
    update("uc-bob", aliceToken, "uc-bob").expectStatus().isForbidden();

    assertThat(userManager.getUser("uc-bob").name()).isEqualTo("Bob");
  }

  @Test
  void theUpdatedProfileIsTheOneInThePathNotTheBodyOrTheQuery() {
    client.post().uri("/users/uc-alice/update?userId=uc-bob")
        .headers(h -> h.setBearerAuth(aliceToken))
        .body(changes("uc-bob"))
        .exchange()
        .expectStatus().isOk();

    assertThat(userManager.getUser("uc-alice").name()).isEqualTo("Changed");
    assertThat(userManager.getUser("uc-bob").name()).isEqualTo("Bob");
  }

  @Test
  void anAdminCanUpdateAnyProfile() {
    update("uc-bob", adminToken, "uc-bob").expectStatus().isOk();

    assertThat(userManager.getUser("uc-bob").name()).isEqualTo("Changed");
  }

  @Test
  void aUserCannotChangeSomeoneElsesPassword() {
    changePassword("uc-bob", aliceToken, "uc-alice").expectStatus().isForbidden();
    changePassword("uc-bob", aliceToken, "uc-bob").expectStatus().isForbidden();

    assertThat(passwordMatches("uc-bob", "password")).isTrue();
  }

  @Test
  void aUserCanChangeTheirOwnPasswordWithTheDetailsInTheBody() {
    changePassword("uc-alice", aliceToken, "uc-bob").expectStatus().isOk();

    assertThat(passwordMatches("uc-alice", "new-password")).isTrue();
    assertThat(passwordMatches("uc-bob", "password")).isTrue();
  }

  @Test
  void passwordsAreNotReadFromTheUrl() {
    client.post().uri("/users/uc-alice/password?userChallenge=password&newPassword=new-password")
        .headers(h -> h.setBearerAuth(aliceToken))
        .exchange()
        .expectStatus().is4xxClientError();

    assertThat(passwordMatches("uc-alice", "password")).isTrue();
  }

  @Test
  void onlyAnAdminCanSearchUsers() {
    client.post().uri("/users")
        .headers(h -> h.setBearerAuth(aliceToken))
        .exchange()
        .expectStatus().isForbidden();

    client.post().uri("/users")
        .headers(h -> h.setBearerAuth(adminToken))
        .exchange()
        .expectStatus().isOk()
        .expectBody(String.class).value(body -> assertThat(body).contains("uc-alice@example.com"));
  }

  private RestTestClient.ResponseSpec update(String pathUserId, String token, String bodyLoginId) {
    return client.post().uri("/users/{userId}/update", pathUserId)
        .headers(h -> h.setBearerAuth(token))
        .body(changes(bodyLoginId))
        .exchange();
  }

  private RestTestClient.ResponseSpec changePassword(String pathUserId, String token, String bodyLoginId) {
    return client.post().uri("/users/{userId}/password", pathUserId)
        .headers(h -> h.setBearerAuth(token))
        .body(new UserPasswordChangeRequest(bodyLoginId, "password", "new-password"))
        .exchange();
  }

  private boolean passwordMatches(String userId, String password) {
    return securityUtilities.getPasswordEncoder()
        .matches(password, userRepository.findById(userId).orElseThrow().password());
  }

  private static UserInformationUpdate changes(String loginId) {
    return UserInformationUpdate.builder()
        .loginId(loginId)
        .email("changed-" + loginId + "@example.com")
        .name("Changed")
        .alias("Changed")
        .phone("555-000-0000")
        .build();
  }

  private String token(User user) {
    return jwtTokenService.generateToken(createUser(user));
  }
}
