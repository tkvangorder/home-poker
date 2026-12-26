package org.homepoker.security;

import org.homepoker.PokerProperties;
import org.homepoker.lib.exception.SecurityException;
import org.homepoker.model.user.User;
import org.homepoker.model.user.UserRole;
import org.jspecify.annotations.Nullable;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Set;

@Service
public class SecurityUtilities {

  private final PokerProperties.Security securitySettings;

  private final PasswordEncoder passwordEncoder = PasswordEncoderFactories.createDelegatingPasswordEncoder();

  public SecurityUtilities(PokerProperties properties) {
    this.securitySettings = properties.security();
  }

  public static boolean userIsAdmin(@Nullable UserDetails user) {
    return user != null && user.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN"));
  }
  public static boolean userIsAdmin(@Nullable User user) {
    return user != null && user.roles().contains(UserRole.ADMIN);
  }

  /**
   * Converts a User object to a UserDetails object.
   *
   * @param user The user to convert
   * @return The UserDetails object
   */
  public PokerUserDetails userToUserDetails(@Nullable User user) {

    if (user == null) {
      throw new UsernameNotFoundException("User not found");
    }

    return new PokerUserDetails(user);
  }

  /** Whether the login ID is in the server's configured list of admins. */
  public boolean isConfiguredAdmin(String userId) {
    return securitySettings.adminUsers().contains(userId);
  }

  public List<String> configuredAdmins() {
    return securitySettings.adminUsers();
  }

  public User assignRolesToUser(User user) {
    if (isConfiguredAdmin(user.id())) {
      return user.withRoles(Set.of(UserRole.ADMIN, UserRole.USER));
    } else {
      return  user.withRoles(Set.of(UserRole.USER));
    }
  }

  @Nullable
  public String encodePassword(String password) {
    return passwordEncoder.encode(password);
  }

  public PasswordEncoder getPasswordEncoder() {
    return passwordEncoder;
  }

  public static User getCurrentUser() {
    PokerUserDetails userDetails = (PokerUserDetails) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
    if (userDetails == null) {
      throw new SecurityException("No user is currently logged in.");
    }
    return userDetails.toUser();
  }
}
