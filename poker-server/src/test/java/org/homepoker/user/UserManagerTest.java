package org.homepoker.user;

import org.homepoker.lib.exception.ValidationException;
import org.homepoker.model.user.User;
import org.homepoker.model.user.UserInformationUpdate;
import org.homepoker.model.user.UserPasswordChangeRequest;
import org.homepoker.model.user.UserRole;
import org.homepoker.security.SecurityUtilities;
import org.homepoker.test.TestDataHelper;
import org.homepoker.test.TestUtils;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.mongodb.core.MongoOperations;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.*;

@ExtendWith(MockitoExtension.class)
public class UserManagerTest {

  private final UserRepositoryInMemory userRepository = new UserRepositoryInMemory();
  private final SecurityUtilities securityUtilities = TestUtils.testSecurityUtilities();

  @Mock
  MongoOperations mongoOperations;

  private final List<Object> published = new ArrayList<>();

  private UserManager userManager;

  @BeforeEach
  public void setup() {
    userManager = new UserManager(userRepository, mongoOperations, securityUtilities, published::add);
  }

  @Test
  public void createAndGetUser() {
    User user = userManager.registerUser(TestDataHelper.user("fred", "password", "Fred"));
    User savedUser = userRepository.findById("fred").orElseThrow();

    // Ensure the user returned from the user manager has its password filtered out.
    assertThat(user.password()).isNull();

    // Make sure the saved user has the correctly encoded password.
    assertThat(securityUtilities.getPasswordEncoder().matches("password", savedUser.password())).isTrue();

    user = userManager.getUser("fred");
    assertThat(user).isNotNull();
    assertThat(user.password()).isNull();
  }

  @Test
  public void registrationKeepsTheAlias() {
    userManager.registerUser(TestDataHelper.user("fred", "password", "Fred Smith").withAlias("Freddy"));

    User savedUser = userManager.getUser("fred");
    assertThat(savedUser.alias()).isEqualTo("Freddy");
    assertThat(savedUser.name()).isEqualTo("Fred Smith");
  }

  @Test
  public void registrationWithoutAnAliasUsesTheName() {
    userManager.registerUser(TestDataHelper.user("fred", "password", "Fred Smith").withAlias(" "));

    assertThat(userManager.getUser("fred").alias()).isEqualTo("Fred Smith");
  }

  @Test
  public void adminCanBeGivenAndTakenAway() {
    userManager.registerUser(TestDataHelper.user("fred", "password", "Fred"));

    assertThat(userManager.setAdmin("fred", true, "admin").roles()).contains(UserRole.ADMIN);
    assertThat(userRepository.findById("fred").orElseThrow().roles()).contains(UserRole.ADMIN);
    assertThat(userManager.setAdmin("fred", false, "admin").roles()).containsExactly(UserRole.USER);

    // The password is still there, and asking for what is already so changes nothing.
    assertThat(userRepository.findById("fred").orElseThrow().password()).isNotBlank();
    userManager.setAdmin("fred", false, "admin");
    assertThat(published).containsExactly(new UserAccessChanged("fred", false), new UserAccessChanged("fred", false));
  }

  @Test
  public void lockingIsStoredAndAnnounced() {
    userManager.registerUser(TestDataHelper.user("fred", "password", "Fred"));

    assertThat(userManager.setLocked("fred", true, "admin").locked()).isTrue();
    assertThat(userRepository.findById("fred").orElseThrow().locked()).isTrue();
    assertThat(userManager.setLocked("fred", false, "admin").locked()).isFalse();
    assertThat(published).containsExactly(new UserAccessChanged("fred", true), new UserAccessChanged("fred", false));
  }

  @Test
  public void configuredAdminsCannotBeChanged() {
    userManager.registerUser(TestDataHelper.user("admin", "password", "Admin"));
    User before = userRepository.findById("admin").orElseThrow();

    for (boolean value : new boolean[]{true, false}) {
      assertThatThrownBy(() -> userManager.setAdmin("admin", value, "fred")).isInstanceOf(ValidationException.class);
      assertThatThrownBy(() -> userManager.setLocked("admin", value, "fred")).isInstanceOf(ValidationException.class);
    }
    assertThatThrownBy(() -> userManager.deleteUser("admin", "fred")).isInstanceOf(ValidationException.class);
    assertThat(userRepository.findById("admin")).contains(before);
    assertThat(published).isEmpty();
  }

  @Test
  public void aUserPutOnTheConfiguredListLaterBecomesAnUnlockedAdmin() {
    userManager.registerUser(TestDataHelper.user("admin", "password", "Admin"));
    userRepository.save(userRepository.findById("admin").orElseThrow().withRoles(Set.of(UserRole.USER)).withLocked(true));

    userManager.restoreConfiguredAdmins();

    User admin = userRepository.findById("admin").orElseThrow();
    assertThat(admin.roles()).contains(UserRole.ADMIN);
    assertThat(admin.locked()).isFalse();
    assertThat(admin.password()).isNotBlank();
  }

  @Test
  public void userValidation() {

    //noinspection DataFlowIssue
    assertThatThrownBy(() -> userManager.registerUser(null))
        .isInstanceOf(IllegalArgumentException.class);

    User user = TestDataHelper.user("fred", "password", "Fred");

    assertThatThrownBy(() -> userManager.registerUser(user.withId(null)))
        .isInstanceOf(IllegalArgumentException.class);

    assertThatThrownBy(() -> userManager.registerUser(user.withPassword("")))
        .isInstanceOf(IllegalArgumentException.class);

    assertThatThrownBy(() -> userManager.registerUser(user.withEmail("")))
        .isInstanceOf(IllegalArgumentException.class);

    assertThatThrownBy(() -> userManager.registerUser(user.withName("")))
        .isInstanceOf(IllegalArgumentException.class);

    assertThatThrownBy(() -> userManager.registerUser(user.withPhone("")))
        .isInstanceOf(IllegalArgumentException.class);

  }

  @Test
  public void updatePassword() {
    userManager.registerUser(TestDataHelper.user("fred", "password", "Fred"));

    UserPasswordChangeRequest request = new UserPasswordChangeRequest("fred", "password", "newpassword");
    userManager.updateUserPassword(request);

    User updatedUser = userRepository.findById("fred").orElseThrow();
    assertThat(securityUtilities.getPasswordEncoder().matches("newpassword", updatedUser.password())).isTrue();
  }

  @Test
  public void updateUserInformation() {
    userManager.registerUser(TestDataHelper.user("fred", "password", "Fred"));

    UserInformationUpdate update = UserInformationUpdate.builder()
        .loginId("fred")
        .email("freddy@fred.com")
        .name("Mr. Fred")
        .alias("Freddy")
        .phone("530-123-FRED")
        .build();

    userManager.updateUserInformation(update);

    User updatedUser = userManager.getUser("fred");
    assertThat(updatedUser).isNotNull();
    assertThat(updatedUser.password()).isNull();

    assertThat(updatedUser.email()).isEqualTo("freddy@fred.com");
    assertThat(updatedUser.name()).isEqualTo("Mr. Fred");
    assertThat(updatedUser.alias()).isEqualTo("Freddy");
    assertThat(updatedUser.phone()).isEqualTo("530-123-FRED");
  }

  @Test
  public void updateUserVaidation() {
    userManager.registerUser(TestDataHelper.user("fred", "password", "Fred"));

    UserInformationUpdate update = UserInformationUpdate.builder()
        .loginId("fred")
        .email("freddy@fred.com")
        .name("Mr. Fred")
        .alias("Freddy")
        .phone("530-123-FRED")
        .build();

    assertThatThrownBy(() -> userManager.updateUserInformation(update.withLoginId(null)))
        .isInstanceOf(IllegalArgumentException.class);

    assertThatThrownBy(() -> userManager.updateUserInformation(update.withEmail("")))
        .isInstanceOf(IllegalArgumentException.class);

    assertThatThrownBy(() -> userManager.updateUserInformation(update.withName("")))
        .isInstanceOf(IllegalArgumentException.class);

    assertThatThrownBy(() -> userManager.updateUserInformation(update.withPhone("")))
        .isInstanceOf(IllegalArgumentException.class);
  }

  @Test
  void deleteUser() {
    userManager.registerUser(TestDataHelper.user("fred", "password", "Fred"));
    assertThat(userManager.getUser("fred")).isNotNull();
    userManager.deleteUser("fred", "admin");
    assertThat(published).containsExactly(new UserAccessChanged("fred", true));
    assertThatThrownBy(() -> userManager.getUser("fred")).isInstanceOf(ValidationException.class);
  }
}