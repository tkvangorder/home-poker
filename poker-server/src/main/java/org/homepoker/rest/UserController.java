package org.homepoker.rest;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.homepoker.lib.exception.SecurityException;
import org.homepoker.model.user.*;
import org.homepoker.security.PokerUserDetails;
import org.homepoker.security.SecurityUtilities;
import org.homepoker.user.UserDeletionService;
import org.homepoker.user.UserManager;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/users")
@Tag(name = "Users", description = "User management operations")
public class UserController {

  private final UserManager userManager;
  private final UserDeletionService userDeletionService;
  private final SecurityUtilities securityUtilities;

  public UserController(UserManager userManager, UserDeletionService userDeletionService, SecurityUtilities securityUtilities) {
    this.userManager = userManager;
    this.userDeletionService = userDeletionService;
    this.securityUtilities = securityUtilities;
  }

  @PostMapping("")
  @PreAuthorize("hasRole('ADMIN')")
  @Operation(summary = "Find users", description = "Search for users by login ID or email. Admin only: the results include contact details.")
  @ApiResponses({
      @ApiResponse(responseCode = "200", description = "Users matching the criteria"),
      @ApiResponse(responseCode = "401", description = "Not authenticated"),
      @ApiResponse(responseCode = "403", description = "Not an admin")
  })
  List<UserAccount> findUsers(UserCriteria criteria) {
    return userManager.findUsers(criteria).stream().map(this::account).toList();
  }

  @GetMapping("/me")
  @Operation(summary = "Get the signed-in user", description = "The user as stored now, so a client can pick up roles that changed since it signed in.")
  @ApiResponses({
      @ApiResponse(responseCode = "200", description = "The signed-in user"),
      @ApiResponse(responseCode = "401", description = "Not authenticated")
  })
  User currentUser(@AuthenticationPrincipal PokerUserDetails user) {
    return user.toUser();
  }

  @PutMapping("/{userId}/admin")
  @PreAuthorize("hasRole('ADMIN')")
  @Operation(summary = "Make a user an admin", description = "Admin only. Refused for the admins in the server's configuration, who cannot be changed.")
  UserAccount grantAdmin(@PathVariable String userId, @AuthenticationPrincipal PokerUserDetails admin) {
    return account(userManager.setAdmin(userId, true, admin.getUsername()));
  }

  @DeleteMapping("/{userId}/admin")
  @PreAuthorize("hasRole('ADMIN')")
  @Operation(summary = "Revoke a user's admin role", description = "Admin only. Refused for the admins in the server's configuration, who cannot be changed.")
  UserAccount revokeAdmin(@PathVariable String userId, @AuthenticationPrincipal PokerUserDetails admin) {
    return account(userManager.setAdmin(userId, false, admin.getUsername()));
  }

  @PutMapping("/{userId}/lock")
  @PreAuthorize("hasRole('ADMIN')")
  @Operation(summary = "Lock a user's account", description = "Admin only. The user cannot sign in, their tokens are refused and their game sockets are closed. Refused for the admins in the server's configuration, who cannot be changed.")
  UserAccount lock(@PathVariable String userId, @AuthenticationPrincipal PokerUserDetails admin) {
    return account(userManager.setLocked(userId, true, admin.getUsername()));
  }

  @DeleteMapping("/{userId}/lock")
  @PreAuthorize("hasRole('ADMIN')")
  @Operation(summary = "Unlock a user's account", description = "Admin only. Refused for the admins in the server's configuration, who cannot be changed.")
  UserAccount unlock(@PathVariable String userId, @AuthenticationPrincipal PokerUserDetails admin) {
    return account(userManager.setLocked(userId, false, admin.getUsername()));
  }

  @DeleteMapping("/{userId}")
  @PreAuthorize("hasRole('ADMIN')")
  @Operation(summary = "Delete a user", description = "Admin only. Deletes the account, the user's files, and their contact details in finished games, which keep their name. Refused while the user is in a game that has not finished, and for the admins in the server's configuration.")
  void deleteUser(@PathVariable String userId, @AuthenticationPrincipal PokerUserDetails admin) {
    userDeletionService.deleteUser(userId, admin.getUsername());
  }

  private UserAccount account(User user) {
    return UserAccount.of(user, securityUtilities.isConfiguredAdmin(user.id()));
  }

  @PostMapping("/{userId}/update")
  @Operation(summary = "Update user information", description = "Update a user's profile information (email, alias, name, phone). Login ID cannot be changed. Only the user themselves or an admin can do this; the path decides whose profile is updated and any login ID in the body is ignored.")
  @ApiResponses({
      @ApiResponse(responseCode = "200", description = "User updated successfully"),
      @ApiResponse(responseCode = "400", description = "Invalid update data"),
      @ApiResponse(responseCode = "401", description = "Not authenticated"),
      @ApiResponse(responseCode = "403", description = "Not this user's profile")
  })
  User updateUserInformation(
      @Parameter(description = "ID of the user to update") @PathVariable String userId,
      @RequestBody UserInformationUpdate update,
      @AuthenticationPrincipal PokerUserDetails user) {

    if (!SecurityUtilities.userIsAdmin(user) && !user.getUsername().equals(userId)) {
      throw new SecurityException("Access Denied");
    }
    return userManager.updateUserInformation(update.withLoginId(userId));
  }

  @PostMapping("/{userId}/password")
  @Operation(summary = "Change user password", description = "Change a user's password. The request body must give the existing password as the user challenge. Only the user themselves or an admin can do this; the path decides whose password is changed and any login ID in the body is ignored.")
  @ApiResponses({
      @ApiResponse(responseCode = "200", description = "Password changed successfully"),
      @ApiResponse(responseCode = "400", description = "Invalid password change request"),
      @ApiResponse(responseCode = "401", description = "Not authenticated"),
      @ApiResponse(responseCode = "403", description = "Not authorized to change this user's password")
  })
  void updateUserPassword(
      @Parameter(description = "ID of the user whose password is changed") @PathVariable String userId,
      @RequestBody UserPasswordChangeRequest passwordRequest,
      @AuthenticationPrincipal PokerUserDetails user) {

    if (!SecurityUtilities.userIsAdmin(user) && !user.getUsername().equals(userId)) {
      throw new SecurityException("Access Denied");
    }
    userManager.updateUserPassword(new UserPasswordChangeRequest(
        userId, passwordRequest.userChallenge(), passwordRequest.newPassword()));
  }

}
