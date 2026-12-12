package org.homepoker.user;

import org.homepoker.file.FileService;
import org.homepoker.lib.exception.SecurityException;
import org.homepoker.lib.exception.ValidationException;
import org.homepoker.model.file.UploadedFile;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;

import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Users' profile pictures. A picture is an ordinary uploaded file kept by the
 * {@link FileService}, under an ID generated when it is saved and recorded as
 * saved by its owner. This service keeps the link from a user to their current
 * picture file.
 * <p>
 * Anyone signed in may see which file is a user's picture and read it. Only the
 * user themselves may set their picture; the user or an admin may remove it.
 */
@Service
public class UserPictureService {

  public static final int MAX_PICTURE_BYTES = 512 * 1024;
  private static final Set<String> ALLOWED_TYPES = Set.of("image/jpeg", "image/png", "image/webp", "image/gif");

  private final FileService fileService;
  private final UserPictureRefRepository pictureRefRepository;

  public UserPictureService(FileService fileService, UserPictureRefRepository pictureRefRepository) {
    this.fileService = fileService;
    this.pictureRefRepository = pictureRefRepository;
  }

  /**
   * @return The picture file ID of every user who has a picture, keyed by login ID.
   */
  public Map<String, String> getPictureFileIds() {
    return pictureRefRepository.findAll().stream()
        .collect(Collectors.toMap(UserPictureRef::userId, UserPictureRef::fileId));
  }

  /**
   * Set a user's picture, replacing any existing one. The picture is saved as a new
   * file; the file it replaces is deleted.
   *
   * @param userId      The login ID of the user the picture is for.
   * @param contentType The image media type.
   * @param data        The image bytes.
   * @param actingUser  The login ID of the user making the change; must be {@code userId}.
   * @return The ID of the new picture file.
   */
  public String setPicture(String userId, @Nullable String contentType, byte[] data, String actingUser) {
    if (!actingUser.equals(userId)) {
      throw new SecurityException("Access Denied");
    }
    if (contentType == null || !ALLOWED_TYPES.contains(contentType)) {
      throw new ValidationException("The picture must be a JPEG, PNG, WebP or GIF image.");
    }
    if (data.length == 0 || data.length > MAX_PICTURE_BYTES) {
      throw new ValidationException("The picture must be between 1 byte and 512KB.");
    }

    String previousFileId = pictureRefRepository.findById(userId).map(UserPictureRef::fileId).orElse(null);
    UploadedFile saved = fileService.saveFile(new UploadedFile(null, contentType, data, actingUser));
    pictureRefRepository.save(new UserPictureRef(userId, saved.id()));
    if (previousFileId != null) {
      fileService.deleteFile(previousFileId, actingUser, false);
    }
    return saved.id();
  }

  /**
   * Remove a user's picture and delete its file. Does nothing if the user has none.
   *
   * @param userId      The login ID of the user whose picture is removed.
   * @param actingUser  The login ID of the user making the change.
   * @param actingAdmin Whether that user is an admin.
   */
  public void removePicture(String userId, String actingUser, boolean actingAdmin) {
    if (!actingAdmin && !actingUser.equals(userId)) {
      throw new SecurityException("Access Denied");
    }
    pictureRefRepository.findById(userId).ifPresent(ref -> {
      pictureRefRepository.deleteById(userId);
      fileService.deleteFile(ref.fileId(), actingUser, actingAdmin);
    });
  }
}
