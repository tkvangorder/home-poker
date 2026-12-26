package org.homepoker.model.user;

import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.*;
import org.jspecify.annotations.Nullable;
import org.springframework.data.annotation.Id;

import java.time.Instant;
import java.util.HashSet;
import java.util.Set;

/**
 * A user registered with the system.
 *
 * @param registeredAt When the user registered. {@code null} for those who did before this was stored.
 */
@Builder
@With
public record User(@Id String id, @Nullable String password, String email, String alias, String name, String phone, Set<UserRole> roles, Boolean locked,
                   @JsonIgnore @Nullable Instant registeredAt) {

  public User(String id, @Nullable String password, String email, @Nullable String alias, String name, String phone, @Nullable Set<UserRole> roles, @Nullable Boolean locked, @Nullable Instant registeredAt) {
    this.id = id;
    this.password = password;
    this.email = email;
    this.alias = alias == null ? name : alias;
    this.name = name;
    this.phone = phone;
    this.roles = roles == null ? Set.of() : roles;
    this.locked = locked != null && locked;
    this.registeredAt = registeredAt;
  }

  /**
   * Leaves out the password hash and the contact details. Commands and events carry a user and are
   * written to the log, where those do not belong.
   */
  @Override
  public String toString() {
    return "User[id=" + id + ", alias=" + alias + ", roles=" + roles + "]";
  }

  public static class UserBuilder {

    public UserBuilder role(UserRole role) {
      if (this.roles != null && this.roles.contains(role)) {
        return this;
      }
      HashSet<UserRole> roles = this.roles == null ? new HashSet<>() : new HashSet<>(this.roles);
      roles.add(role);
      this.roles = Set.copyOf(roles);
      return this;
    }
  }
}
