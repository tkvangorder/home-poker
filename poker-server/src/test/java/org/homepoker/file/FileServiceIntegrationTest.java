package org.homepoker.file;

import org.homepoker.lib.exception.SecurityException;
import org.homepoker.lib.exception.ValidationException;
import org.homepoker.model.file.UploadedFile;
import org.homepoker.test.BaseIntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class FileServiceIntegrationTest extends BaseIntegrationTest {

  private static final byte[] DATA = {1, 2, 3};

  @Autowired FileService fileService;
  @Autowired UploadedFileRepository fileRepository;

  private String fileId;

  @BeforeEach
  void setUp() {
    fileRepository.deleteAll();
    fileId = fileService.saveFile(new UploadedFile(null, "image/png", DATA, "alice")).id();
  }

  @Test
  void aSavedFileGetsAGeneratedIdAndRecordsWhoSavedIt() {
    String second = fileService.saveFile(new UploadedFile(null, "image/png", DATA, "alice")).id();
    assertThat(fileId).isNotBlank().isNotEqualTo(second);

    UploadedFile file = fileService.getFile(fileId);
    assertThat(file.userUploadedBy()).isEqualTo("alice");
    assertThat(file.data()).isEqualTo(DATA);
  }

  @Test
  void aUserCanOnlyUploadSoManyFiles() {
    // setUp() has already saved one for alice.
    for (int i = 1; i < FileService.MAX_FILES_PER_USER; i++) {
      fileService.uploadFile(new UploadedFile(null, "image/png", DATA, "alice"), "alice");
    }
    assertThatThrownBy(() -> fileService.uploadFile(new UploadedFile(null, "image/png", DATA, "alice"), "alice"))
        .isInstanceOf(ValidationException.class);

    fileService.uploadFile(new UploadedFile(null, "image/png", DATA, "bob"), "bob");
    assertThat(fileRepository.countByUserUploadedBy("alice")).isEqualTo(FileService.MAX_FILES_PER_USER);
  }

  @Test
  void theUserWhoSavedAFileCanDeleteIt() {
    fileService.deleteFile(fileId, "alice", false);
    assertThat(fileRepository.findById(fileId)).isEmpty();
  }

  @Test
  void anotherUserCannotDeleteIt() {
    assertThatThrownBy(() -> fileService.deleteFile(fileId, "bob", false))
        .isInstanceOf(SecurityException.class);
    assertThat(fileRepository.findById(fileId)).isPresent();
  }

  @Test
  void anAdminCanDeleteAnyFile() {
    fileService.deleteFile(fileId, "boss", true);
    assertThat(fileRepository.findById(fileId)).isEmpty();
  }

  @Test
  void deletingAFileThatDoesNotExistDoesNothing() {
    fileService.deleteFile("no-such-file", "bob", false);
  }
}
