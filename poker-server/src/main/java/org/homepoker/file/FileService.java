package org.homepoker.file;

import org.homepoker.lib.exception.SecurityException;
import org.homepoker.lib.exception.ValidationException;
import org.homepoker.model.file.UploadedFile;
import org.springframework.stereotype.Service;
import org.springframework.util.Assert;

@Service
public class FileService {

  /** How many files a user may have stored before they can upload no more. */
  public static final int MAX_FILES_PER_USER = 20;

  private final UploadedFileRepository uploadedFileRepository;

  public FileService(UploadedFileRepository uploadedFileRepository) {
    this.uploadedFileRepository = uploadedFileRepository;
  }

  /**
   * Save a file a user chose to upload, if they have room for it.
   */
  public UploadedFile uploadFile(UploadedFile uploadedFile, String userId) {
    if (uploadedFileRepository.countByUserUploadedBy(userId) >= MAX_FILES_PER_USER) {
      throw new ValidationException("You cannot upload more than " + MAX_FILES_PER_USER + " files.");
    }
    return saveFile(uploadedFile);
  }

  /**
   * Save a file without counting it against anyone's limit, for callers that keep their own.
   */
  public UploadedFile saveFile(UploadedFile uploadedFile) {
    Assert.hasText(uploadedFile.contentType(), "The file content type is required.");
    Assert.isNull(uploadedFile.id(), "The file ID will be assigned after the file has been saved.");

    return uploadedFileRepository.save(uploadedFile);
  }

  /**
   * Delete a file. Only the user who saved it, or an admin, may delete it. Deleting a
   * file that does not exist does nothing.
   *
   * @param id      The ID of the file to delete.
   * @param userId  The login ID of the user deleting the file.
   * @param isAdmin Whether that user is an admin.
   */
  public void deleteFile(String id, String userId, boolean isAdmin) {
    uploadedFileRepository.findById(id).ifPresent(existing -> {
      requireWriteAccess(existing, userId, isAdmin);
      uploadedFileRepository.deleteById(id);
    });
  }

  /** Delete every file a user saved, when the user is deleted. */
  public void deleteFilesOf(String userId) {
    uploadedFileRepository.deleteByUserUploadedBy(userId);
  }

  public UploadedFile getFile(String id) {
    return uploadedFileRepository.findById(id)
        .orElseThrow(() -> new ValidationException("The file does not exist."));
  }

  private static void requireWriteAccess(UploadedFile file, String userId, boolean isAdmin) {
    if (!isAdmin && !userId.equals(file.userUploadedBy())) {
      throw new SecurityException("Access Denied");
    }
  }

}
