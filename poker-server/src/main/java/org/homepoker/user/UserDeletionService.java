package org.homepoker.user;

import org.homepoker.file.FileService;
import org.homepoker.game.cash.CashGameService;
import org.homepoker.lib.exception.ValidationException;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * Deletes a user for good: their account, their files and the contact details in their games.
 * <p>
 * Finished games keep the user's ID and names, so their standings and replays still make sense.
 */
@Service
public class UserDeletionService {

  private final UserManager userManager;
  private final CashGameService cashGameService;
  private final UserPictureService userPictureService;
  private final FileService fileService;

  public UserDeletionService(UserManager userManager, CashGameService cashGameService,
      UserPictureService userPictureService, FileService fileService) {
    this.userManager = userManager;
    this.cashGameService = cashGameService;
    this.userPictureService = userPictureService;
    this.fileService = fileService;
  }

  /**
   * @param userId      The user to delete. Not one of the configured admins.
   * @param requestedBy The admin who asked.
   * @throws ValidationException If the user cannot be deleted, or is in a game that has not finished
   */
  public void deleteUser(String userId, String requestedBy) {
    userManager.findChangeableUser(userId);
    List<String> games = cashGameService.findUnfinishedGameNames(userId);
    if (!games.isEmpty()) {
      throw new ValidationException("This user is in a game that has not finished (" + String.join(", ", games)
          + "). End the game first, or lock the account instead.");
    }
    // The account goes last, so that a deletion that failed halfway can be asked for again.
    cashGameService.removeContactDetails(userId);
    userPictureService.removePicture(userId, requestedBy, true);
    fileService.deleteFilesOf(userId);
    userManager.deleteUser(userId, requestedBy);
  }
}
