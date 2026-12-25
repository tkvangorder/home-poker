package org.homepoker.model.event.user;

import org.jspecify.annotations.Nullable;

/**
 * How to reach a player. Sent only to admins, in {@link GameSnapshot#contacts()}.
 */
public record PlayerContact(@Nullable String email, @Nullable String phone) {

  /** Contact details do not belong in the log. */
  @Override
  public String toString() {
    return "PlayerContact[hidden]";
  }
}
