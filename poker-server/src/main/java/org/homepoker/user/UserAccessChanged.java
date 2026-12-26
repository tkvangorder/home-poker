package org.homepoker.user;

/**
 * Published after an admin changed what a user may do. An open game socket keeps the roles its user
 * had on connecting, so it has to be closed for the change to take effect.
 *
 * @param locked The user is now locked and may not connect again.
 */
public record UserAccessChanged(String userId, boolean locked) {
}
