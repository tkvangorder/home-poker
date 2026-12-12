package org.homepoker.rest;

import org.homepoker.file.UploadedFileRepository;
import org.homepoker.model.user.User;
import org.homepoker.rest.UserPictureController.PictureFile;
import org.homepoker.security.JwtTokenService;
import org.homepoker.test.BaseIntegrationTest;
import org.homepoker.test.TestDataHelper;
import org.homepoker.user.UserPictureRefRepository;
import org.homepoker.user.UserPictureService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class UserPictureControllerIntegrationTest extends BaseIntegrationTest {

  private static final String PICTURE_PATH = "/users/{userId}/picture";
  private static final ParameterizedTypeReference<Map<String, String>> FILE_IDS = new ParameterizedTypeReference<>() {};
  private static final byte[] IMAGE = {(byte) 0xFF, (byte) 0xD8, 1, 2, 3, 4};

  @Autowired JwtTokenService jwtTokenService;
  @Autowired UploadedFileRepository fileRepository;
  @Autowired UserPictureRefRepository pictureRefRepository;

  private RestTestClient client;
  private String aliceToken;
  private String bobToken;

  @BeforeEach
  void setUp() {
    client = RestTestClient.bindToServer().baseUrl("http://localhost:" + serverPort).build();
    fileRepository.deleteAll();
    pictureRefRepository.deleteAll();
    aliceToken = token(TestDataHelper.user("pic-alice", "password", "Alice"));
    bobToken = token(TestDataHelper.user("pic-bob", "password", "Bob"));
  }

  @Test
  void nobodyHasAPictureToStartWith() {
    assertThat(pictureFileIds(aliceToken)).isEmpty();
  }

  @Test
  void aUserCanSetTheirPictureAndOtherPlayersCanFindAndReadIt() {
    String fileId = uploadOk("pic-alice", aliceToken, "image/jpeg", IMAGE);

    // One request tells another player whose picture is which file...
    assertThat(pictureFileIds(bobToken)).containsExactly(Map.entry("pic-alice", fileId));

    // ...and the file itself comes from the ordinary file endpoint.
    client.get().uri("/files/{fileId}", fileId)
        .headers(h -> h.setBearerAuth(bobToken))
        .exchange()
        .expectStatus().isOk()
        .expectHeader().contentType(MediaType.IMAGE_JPEG)
        .expectBody(byte[].class).value(body -> assertThat(body).isEqualTo(IMAGE));
  }

  @Test
  void thePictureFileHasAGeneratedIdAndIsRecordedAsSavedByItsOwner() {
    String fileId = uploadOk("pic-alice", aliceToken, "image/jpeg", IMAGE);

    assertThat(fileId).isNotBlank().doesNotContain("pic-alice");
    assertThat(fileRepository.findById(fileId)).get()
        .satisfies(file -> assertThat(file.userUploadedBy()).isEqualTo("pic-alice"));
  }

  @Test
  void replacingAPictureSavesANewFileAndDeletesTheOldOne() {
    String first = uploadOk("pic-alice", aliceToken, "image/jpeg", IMAGE);
    String second = uploadOk("pic-alice", aliceToken, "image/png", new byte[]{7, 8});

    assertThat(second).isNotEqualTo(first);
    assertThat(pictureFileIds(aliceToken)).containsExactly(Map.entry("pic-alice", second));
    assertThat(fileRepository.findById(first)).isEmpty();
    assertThat(fileRepository.count()).isEqualTo(1);
  }

  @Test
  void aUserCanRemoveTheirPicture() {
    String fileId = uploadOk("pic-alice", aliceToken, "image/png", IMAGE);

    client.delete().uri(PICTURE_PATH, "pic-alice")
        .headers(h -> h.setBearerAuth(aliceToken))
        .exchange()
        .expectStatus().isNoContent();

    assertThat(pictureFileIds(aliceToken)).isEmpty();
    assertThat(fileRepository.findById(fileId)).isEmpty();
  }

  @Test
  void aUserCannotChangeSomeoneElsesPicture() {
    String fileId = uploadOk("pic-alice", aliceToken, "image/jpeg", IMAGE);

    upload("pic-alice", bobToken, "image/jpeg", new byte[]{9}).expectStatus().isForbidden();
    client.delete().uri(PICTURE_PATH, "pic-alice")
        .headers(h -> h.setBearerAuth(bobToken))
        .exchange()
        .expectStatus().isForbidden();

    assertThat(pictureFileIds(aliceToken)).containsExactly(Map.entry("pic-alice", fileId));
    assertThat(fileRepository.findById(fileId)).get()
        .satisfies(picture -> assertThat(picture.data()).isEqualTo(IMAGE));
    assertThat(fileRepository.count()).isEqualTo(1);
  }

  @Test
  void anAdminCanRemoveAnyPictureButNotSetOne() {
    String fileId = uploadOk("pic-alice", aliceToken, "image/jpeg", IMAGE);
    // The id "admin" is in adminUsers in application-test.yml, so registering it grants the admin role.
    String adminToken = token(TestDataHelper.user("admin", "password", "Admin"));

    upload("pic-alice", adminToken, "image/jpeg", new byte[]{9}).expectStatus().isForbidden();
    assertThat(pictureFileIds(adminToken)).containsExactly(Map.entry("pic-alice", fileId));

    client.delete().uri(PICTURE_PATH, "pic-alice")
        .headers(h -> h.setBearerAuth(adminToken))
        .exchange()
        .expectStatus().isNoContent();
    assertThat(pictureFileIds(adminToken)).isEmpty();
    assertThat(fileRepository.findById(fileId)).isEmpty();
  }

  @Test
  void rejectsFilesThatAreNotImagesOrAreTooLarge() {
    upload("pic-alice", aliceToken, "text/html", IMAGE).expectStatus().isBadRequest();
    upload("pic-alice", aliceToken, "image/jpeg", new byte[UserPictureService.MAX_PICTURE_BYTES + 1])
        .expectStatus().isBadRequest();
    assertThat(pictureFileIds(aliceToken)).isEmpty();
    assertThat(fileRepository.count()).isZero();
  }

  @Test
  void picturesRequireAuthentication() {
    client.get().uri("/users/pictures")
        .exchange()
        .expectStatus().value(status -> assertThat(status).isIn(401, 403));
  }

  private Map<String, String> pictureFileIds(String token) {
    Map<String, String> ids = client.get().uri("/users/pictures")
        .headers(h -> h.setBearerAuth(token))
        .exchange()
        .expectStatus().isOk()
        .expectBody(FILE_IDS)
        .returnResult().getResponseBody();
    assertThat(ids).isNotNull();
    return ids;
  }

  private String uploadOk(String userId, String token, String contentType, byte[] bytes) {
    PictureFile saved = upload(userId, token, contentType, bytes)
        .expectStatus().isOk()
        .expectBody(PictureFile.class)
        .returnResult().getResponseBody();
    assertThat(saved).isNotNull();
    return saved.fileId();
  }

  private RestTestClient.ResponseSpec upload(String userId, String token, String contentType, byte[] bytes) {
    HttpHeaders partHeaders = new HttpHeaders();
    partHeaders.setContentType(MediaType.parseMediaType(contentType));
    ByteArrayResource resource = new ByteArrayResource(bytes) {
      @Override
      public String getFilename() {
        return "picture";
      }
    };
    MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
    body.add("file", new HttpEntity<>(resource, partHeaders));
    return client.put().uri(PICTURE_PATH, userId)
        .headers(h -> h.setBearerAuth(token))
        .contentType(MediaType.MULTIPART_FORM_DATA)
        .body(body)
        .exchange();
  }

  private String token(User user) {
    return jwtTokenService.generateToken(createUser(user));
  }
}
