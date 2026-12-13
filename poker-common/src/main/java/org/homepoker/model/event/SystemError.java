package org.homepoker.model.event;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Builder;
import org.jspecify.annotations.Nullable;

import java.time.Instant;

/**
 * Something went wrong in the server while handling a user's command. It is sent to that user,
 * so it says only that it happened: the exception can describe the server's insides, and is
 * never serialized. Whoever creates this event logs the exception.
 */
@Builder
public record SystemError(
    Instant timestamp,
    @Nullable
    String gameId,
    @Nullable
    String userId,
    @Nullable
    String tableId,

    @JsonIgnore
    RuntimeException exception
) implements PokerEvent {

  @JsonProperty(access = JsonProperty.Access.READ_ONLY)
  public String message() {
    return "An unexpected error occurred.";
  }
}
