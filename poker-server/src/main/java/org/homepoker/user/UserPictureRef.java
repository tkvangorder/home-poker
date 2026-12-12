package org.homepoker.user;

import org.springframework.data.annotation.Id;

/**
 * Which uploaded file is a user's profile picture. The file itself is kept by the
 * file service under an ID generated when it is saved; this is the only place that
 * ties that ID to a user.
 *
 * @param userId The login ID of the user.
 * @param fileId The ID of the uploaded file holding their picture.
 */
public record UserPictureRef(@Id String userId, String fileId) {
}
