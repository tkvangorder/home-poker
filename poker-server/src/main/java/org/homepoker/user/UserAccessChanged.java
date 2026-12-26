package org.homepoker.user;

/**
 * Published after an admin changed what a user may do, or deleted them. An open game socket keeps the roles its user
 * had on connecting, so it has to be closed for the change to take effect.
 *
 * @param shutOut The user is now locked or deleted and may not connect again.
 */
public record UserAccessChanged(String userId, boolean shutOut) {
}
