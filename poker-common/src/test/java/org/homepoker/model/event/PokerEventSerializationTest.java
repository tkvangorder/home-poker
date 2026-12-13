package org.homepoker.model.event;

import org.homepoker.model.event.game.ChatMessage;
import org.homepoker.model.event.game.PlayerAwayChanged;
import org.homepoker.model.event.game.PlayerDisconnected;
import org.homepoker.model.event.game.PlayerLeft;
import org.homepoker.model.event.game.PlayerReconnected;
import org.homepoker.model.event.game.PlayerUnseated;
import org.homepoker.model.event.table.BlindPosted;
import org.homepoker.model.event.table.CardsShown;
import org.homepoker.model.event.table.ItemThrown;
import org.homepoker.model.event.table.PlayerEmoted;
import org.homepoker.model.event.table.WaitingForRebuys;
import org.homepoker.model.event.user.ProfilePictures;
import org.homepoker.model.game.BlindType;
import org.homepoker.model.game.Emote;
import org.homepoker.model.game.ThrowableItem;
import org.homepoker.model.poker.Card;
import org.homepoker.model.poker.CardSuit;
import org.homepoker.model.poker.CardValue;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Round-trip serialization tests for the new event types added in the
 * 2026-04-17 event-sequencing spec. Verifies that {@code sequenceNumber}
 * is preserved through JSON ser/de — clients depend on this for gap
 * detection.
 */
class PokerEventSerializationTest {

  private final ObjectMapper objectMapper = JsonMapper.builder().build();

  @Test
  void systemErrorNeverSendsTheException() {
    SystemError error = SystemError.builder()
        .timestamp(Instant.parse("2026-04-25T12:00:00Z"))
        .gameId("g1")
        .userId("alice")
        .exception(new IllegalStateException("secret detail"))
        .build();

    assertThat(objectMapper.readValue(objectMapper.writeValueAsString(error), Map.class).keySet())
        .isEqualTo(Set.of("timestamp", "gameId", "userId", "tableId", "eventType", "message", "valid"));
    assertThat(objectMapper.writeValueAsString(error)).doesNotContain("secret detail", "stackTrace");
  }

  @Test
  void profilePicturesRoundTrips() {
    ProfilePictures original = new ProfilePictures(
        Instant.parse("2026-04-25T12:00:00Z"),
        "alice",
        "g1",
        Map.of("alice", "file-1", "bob", "file-2")
    );
    String json = objectMapper.writeValueAsString(original);
    ProfilePictures parsed = objectMapper.readValue(json, ProfilePictures.class);
    assertThat(parsed).isEqualTo(original);
  }

  @Test
  void chatMessageRoundTripsWithSequenceNumber() {
    ChatMessage original = new ChatMessage(
        Instant.parse("2026-12-12T12:00:00Z"),
        11L,
        "g1",
        "alice",
        "nice hand"
    );
    String json = objectMapper.writeValueAsString(original);
    ChatMessage parsed = objectMapper.readValue(json, ChatMessage.class);
    assertThat(parsed).isEqualTo(original);
    assertThat(parsed.sequenceNumber()).isEqualTo(11L);
    assertThat(original.withSequenceNumber(12L).sequenceNumber()).isEqualTo(12L);
  }

  @Test
  void playerEmotedRoundTripsWithSequenceNumber() {
    PlayerEmoted original = new PlayerEmoted(
        Instant.parse("2026-12-12T12:00:00Z"), 7L, "g1", "t1", 3, "alice", Emote.TILT);
    String json = objectMapper.writeValueAsString(original);
    PlayerEmoted parsed = objectMapper.readValue(json, PlayerEmoted.class);
    assertThat(parsed).isEqualTo(original);
    assertThat(original.withSequenceNumber(8L).sequenceNumber()).isEqualTo(8L);
  }

  @Test
  void itemThrownRoundTripsWithSequenceNumber() {
    ItemThrown original = new ItemThrown(
        Instant.parse("2026-12-12T12:00:00Z"), 9L, "g1", "t1", 3, "alice", 5, "bob",
        ThrowableItem.FISH, 10);
    String json = objectMapper.writeValueAsString(original);
    ItemThrown parsed = objectMapper.readValue(json, ItemThrown.class);
    assertThat(parsed).isEqualTo(original);
    assertThat(original.withSequenceNumber(10L)).isEqualTo(new ItemThrown(
        original.timestamp(), 10L, "g1", "t1", 3, "alice", 5, "bob", ThrowableItem.FISH, 10));
  }

  /** Emotes and thrown items are broadcast to the table: they must never carry seat contents. */
  @Test
  void emoteAndThrowEventsCarryNoCardsOrIntents() {
    String emoted = objectMapper.writeValueAsString(new PlayerEmoted(
        Instant.parse("2026-12-12T12:00:00Z"), 7L, "g1", "t1", 3, "alice", Emote.TILT));
    String thrown = objectMapper.writeValueAsString(new ItemThrown(
        Instant.parse("2026-12-12T12:00:00Z"), 9L, "g1", "t1", 3, "alice", 5, "bob", ThrowableItem.FISH, 10));

    assertThat(objectMapper.readTree(emoted).propertyNames()).containsExactlyInAnyOrder(
        "eventType", "timestamp", "sequenceNumber", "gameId", "tableId", "seatPosition", "userId", "emote", "valid");
    assertThat(objectMapper.readTree(thrown).propertyNames()).containsExactlyInAnyOrder(
        "eventType", "timestamp", "sequenceNumber", "gameId", "tableId", "seatPosition", "userId",
        "targetSeatPosition", "targetUserId", "item", "cooldownSeconds", "valid");
  }

  @Test
  void blindPostedRoundTripsWithSequenceNumber() {
    BlindPosted original = new BlindPosted(
        Instant.parse("2026-04-25T12:00:00Z"),
        42L,
        "g1",
        "t1",
        3,
        "alice",
        BlindType.SMALL,
        50L
    );
    String json = objectMapper.writeValueAsString(original);
    BlindPosted parsed = objectMapper.readValue(json, BlindPosted.class);
    assertThat(parsed).isEqualTo(original);
    assertThat(parsed.sequenceNumber()).isEqualTo(42L);
  }

  @Test
  void playerDisconnectedRoundTripsWithSequenceNumber() {
    PlayerDisconnected original = new PlayerDisconnected(
        Instant.parse("2026-04-25T12:00:00Z"),
        7L,
        "g1",
        "alice"
    );
    String json = objectMapper.writeValueAsString(original);
    PlayerDisconnected parsed = objectMapper.readValue(json, PlayerDisconnected.class);
    assertThat(parsed).isEqualTo(original);
    assertThat(parsed.sequenceNumber()).isEqualTo(7L);
  }

  @Test
  void playerAwayChangedRoundTripsWithSequenceNumber() {
    PlayerAwayChanged original = new PlayerAwayChanged(
        Instant.parse("2026-12-12T12:00:00Z"), 9L, "g1", "alice", true);
    String json = objectMapper.writeValueAsString(original);
    PlayerAwayChanged parsed = objectMapper.readValue(json, PlayerAwayChanged.class);
    assertThat(parsed).isEqualTo(original);
    assertThat(parsed.sequenceNumber()).isEqualTo(9L);
  }

  @Test
  void playerLeftRoundTripsWithSequenceNumber() {
    PlayerLeft original = new PlayerLeft(
        Instant.parse("2026-12-12T12:00:00Z"), 10L, "g1", "alice", "TABLE-0", 4);
    String json = objectMapper.writeValueAsString(original);
    PlayerLeft parsed = objectMapper.readValue(json, PlayerLeft.class);
    assertThat(parsed).isEqualTo(original);
    assertThat(parsed.sequenceNumber()).isEqualTo(10L);

    PlayerLeft unseated = new PlayerLeft(Instant.parse("2026-12-12T12:00:00Z"), 11L, "g1", "alice", null, null);
    assertThat(objectMapper.readValue(objectMapper.writeValueAsString(unseated), PlayerLeft.class)).isEqualTo(unseated);
  }

  @Test
  void playerReconnectedRoundTripsWithSequenceNumber() {
    PlayerReconnected original = new PlayerReconnected(
        Instant.parse("2026-04-25T12:00:00Z"),
        8L,
        "g1",
        "alice"
    );
    String json = objectMapper.writeValueAsString(original);
    PlayerReconnected parsed = objectMapper.readValue(json, PlayerReconnected.class);
    assertThat(parsed).isEqualTo(original);
    assertThat(parsed.sequenceNumber()).isEqualTo(8L);
  }

  @Test
  void waitingForRebuysRoundTripsWithSequenceNumber() {
    WaitingForRebuys original = new WaitingForRebuys(
        Instant.parse("2026-12-12T12:00:00Z"),
        7L,
        "g1",
        "t1",
        List.of("alice", "bob"),
        Instant.parse("2026-12-12T12:00:30Z")
    );
    String json = objectMapper.writeValueAsString(original);
    WaitingForRebuys parsed = objectMapper.readValue(json, WaitingForRebuys.class);
    assertThat(parsed).isEqualTo(original);
    assertThat(parsed.sequenceNumber()).isEqualTo(7L);
  }

  @Test
  void playerUnseatedRoundTripsWithSequenceNumber() {
    PlayerUnseated original = new PlayerUnseated(
        Instant.parse("2026-12-12T12:00:30Z"),
        9L,
        "g1",
        "alice",
        "t1",
        4
    );
    String json = objectMapper.writeValueAsString(original);
    PlayerUnseated parsed = objectMapper.readValue(json, PlayerUnseated.class);
    assertThat(parsed).isEqualTo(original);
    assertThat(parsed.sequenceNumber()).isEqualTo(9L);
  }

  @Test
  void cardsShownRoundTripsWithSequenceNumber() {
    CardsShown original = new CardsShown(
        Instant.parse("2026-04-25T12:00:00Z"),
        7L,
        "g1",
        "t1",
        4,
        "alice",
        List.of(new CardsShown.ShownCard(1, new Card(CardValue.ACE, CardSuit.SPADE))),
        null
    );
    String json = objectMapper.writeValueAsString(original);
    CardsShown parsed = objectMapper.readValue(json, CardsShown.class);
    assertThat(parsed).isEqualTo(original);
    assertThat(parsed.sequenceNumber()).isEqualTo(7L);
    assertThat(parsed.withSequenceNumber(8L).sequenceNumber()).isEqualTo(8L);
  }
}
