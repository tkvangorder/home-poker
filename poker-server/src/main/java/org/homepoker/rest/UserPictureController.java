package org.homepoker.rest;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.homepoker.lib.exception.ValidationException;
import org.homepoker.security.PokerUserDetails;
import org.homepoker.security.SecurityUtilities;
import org.homepoker.user.UserPictureService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.Map;

/**
 * Profile pictures. The images themselves are uploaded files, read through
 * {@code GET /files/{fileId}}; this controller says which file is whose picture and
 * lets a user change theirs. The rules are in {@link UserPictureService}.
 */
@RestController
@RequestMapping("/users")
@Tag(name = "Users", description = "User management operations")
public class UserPictureController {

  private final UserPictureService pictureService;

  public UserPictureController(UserPictureService pictureService) {
    this.pictureService = pictureService;
  }

  /**
   * The ID of a user's picture file.
   *
   * @param fileId The uploaded file holding the picture; download it from {@code /files/{fileId}}.
   */
  public record PictureFile(String fileId) {
  }

  @GetMapping("/pictures")
  @Operation(summary = "Get every user's profile picture file",
      description = "Returns a map of user ID to picture file ID, for the users who have a picture. Download a picture from /files/{fileId}.")
  @ApiResponses({
      @ApiResponse(responseCode = "200", description = "Map of user ID to picture file ID"),
      @ApiResponse(responseCode = "401", description = "Not authenticated")
  })
  public Map<String, String> getPictureFileIds() {
    return pictureService.getPictureFileIds();
  }

  @PutMapping("/{userId}/picture")
  @Operation(summary = "Set a user's profile picture", description = "Upload a JPEG, PNG, WebP or GIF image (max 512KB). Replaces any existing picture. Only the user themselves can do this.")
  @ApiResponses({
      @ApiResponse(responseCode = "200", description = "Picture saved; returns the ID of the new picture file"),
      @ApiResponse(responseCode = "400", description = "Not an accepted image type, or too large"),
      @ApiResponse(responseCode = "401", description = "Not authenticated"),
      @ApiResponse(responseCode = "403", description = "Only the user themselves can set their picture")
  })
  public PictureFile setPicture(
      @Parameter(description = "ID of the user") @PathVariable String userId,
      @RequestParam("file") MultipartFile file,
      @AuthenticationPrincipal PokerUserDetails user) {
    try {
      return new PictureFile(pictureService.setPicture(userId, file.getContentType(), file.getBytes(), user.getUsername()));
    } catch (IOException exception) {
      throw new ValidationException("An error occurred while reading the picture.");
    }
  }

  @DeleteMapping("/{userId}/picture")
  @Operation(summary = "Remove a user's profile picture", description = "The user themselves or an admin can do this.")
  @ApiResponses({
      @ApiResponse(responseCode = "204", description = "Picture removed (or there was none)"),
      @ApiResponse(responseCode = "401", description = "Not authenticated"),
      @ApiResponse(responseCode = "403", description = "Not this user's picture")
  })
  public ResponseEntity<Void> deletePicture(
      @Parameter(description = "ID of the user") @PathVariable String userId,
      @AuthenticationPrincipal PokerUserDetails user) {
    pictureService.removePicture(userId, user.getUsername(), SecurityUtilities.userIsAdmin(user));
    return ResponseEntity.noContent().build();
  }
}
