package org.homepoker.security;

import org.homepoker.model.user.User;
import org.jspecify.annotations.Nullable;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.Date;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Extension of the poker user that implements Spring'g UserDetails interface.
 *
 * @author tyler.vangorder
 */
public class PokerUserDetails implements UserDetails {

  private final User user;
  private final Set<GrantedAuthority> authorities;

  PokerUserDetails(User user) {
    this.user = user;
    this.authorities = user.roles().stream()
        .map(r -> new SimpleGrantedAuthority("ROLE_" + r.name()))
        .collect(Collectors.toSet());
  }

  public User toUser() {
    return user.withPassword(null);
  }
  
  @Override
  public Collection<? extends GrantedAuthority> getAuthorities() {
    return authorities;
  }

  @Override
  public boolean isAccountNonLocked() {
    return !user.locked();
  }

  /**
   * Whether a token was issued before this user registered. It then belongs to a deleted user who had
   * the same login ID, and must not let them into the new user's account.
   */
  public boolean registeredAfter(@Nullable Date tokenIssuedAt) {
    // A token's time is in whole seconds.
    return user.registeredAt() != null && (tokenIssuedAt == null
        || tokenIssuedAt.toInstant().isBefore(user.registeredAt().truncatedTo(ChronoUnit.SECONDS)));
  }

  @Override
  public String getUsername() {
    return user.id();
  }

  @Override
  public String getPassword() {
		//noinspection DataFlowIssue
		return user.password();
  }

}
