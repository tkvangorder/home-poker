package org.homepoker.model.event.user;

import org.homepoker.model.event.EventMarker;
import org.homepoker.model.event.UserEvent;

import java.time.Instant;
import java.util.Map;

/**
 * Which uploaded file is the profile picture of each player in the game, sent in
 * response to a {@code GetProfilePictures} command. A player who is not in the map
 * has no picture.
 *
 * @param timestamp      When the answer was produced.
 * @param userId         The requesting user.
 * @param gameId         The game the request was made through.
 * @param pictureFileIds User ID to picture file ID; download a picture from {@code /files/{fileId}}.
 */
@EventMarker
public record ProfilePictures(
    Instant timestamp,
    String userId,
    String gameId,
    Map<String, String> pictureFileIds
) implements UserEvent {
}
