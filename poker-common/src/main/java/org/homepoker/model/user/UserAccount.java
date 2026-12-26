package org.homepoker.model.user;

import java.util.Set;

/**
 * A user as the user administration shows them. Admins only: it includes contact details.
 *
 * @param configuredAdmin The login ID is in the server's configured list of admins. Such a user is
 *                        always an admin and cannot be locked.
 */
public record UserAccount(String id, String alias, String name, String email, String phone,
                          Set<UserRole> roles, boolean locked, boolean configuredAdmin) {

  public static UserAccount of(User user, boolean configuredAdmin) {
    return new UserAccount(user.id(), user.alias(), user.name(), user.email(), user.phone(),
        user.roles(), user.locked(), configuredAdmin);
  }

  /** Leaves out the contact details, which do not belong in the log. */
  @Override
  public String toString() {
    return "UserAccount[id=" + id + ", roles=" + roles + ", locked=" + locked + "]";
  }
}
