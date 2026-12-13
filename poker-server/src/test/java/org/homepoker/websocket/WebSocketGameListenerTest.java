package org.homepoker.websocket;

import org.homepoker.model.MessageSeverity;
import org.homepoker.model.event.SystemError;
import org.homepoker.model.event.game.ChatMessage;
import org.homepoker.model.event.game.GameMessage;
import org.homepoker.model.event.table.HandStarted;
import org.homepoker.model.event.table.HoleCardsDealt;
import org.homepoker.model.event.user.UserMessage;
import org.homepoker.model.user.User;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.SessionLimitExceededException;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;

class WebSocketGameListenerTest {

  private static final User ALICE = User.builder()
      .id("alice")
      .password("pass")
      .email("alice@test.com")
      .name("Alice")
      .phone("555-0001")
      .build();

  private static final String OTHER_USER_ID = "bob";

  private WebSocketGameListener listener;

  @BeforeEach
  void setUp() {
    WebSocketSession session = mock(WebSocketSession.class);
    ObjectMapper mapper = JsonMapper.builder().build();
    listener = new WebSocketGameListener(ALICE, session, mapper);
  }

  @Test
  void acceptsEvent_gameMessage_broadcast() {
    GameMessage event = new GameMessage(Instant.now(), 0L, "game1", "Hello");
    assertThat(listener.acceptsEvent(event)).isTrue();
  }

  @Test
  void acceptsEvent_chatMessageFromAnotherPlayer_broadcast() {
    ChatMessage event = new ChatMessage(Instant.now(), 0L, "game1", "bob", "Hello");
    assertThat(listener.acceptsEvent(event)).isTrue();
  }

  @Test
  void acceptsEvent_handStarted_broadcast() {
    HandStarted event = new HandStarted(Instant.now(), 0L, "game1", "table1", 1, 0, 1, 2, 5, 10, 10, 10, java.util.List.of());
    assertThat(listener.acceptsEvent(event)).isTrue();
  }

  @Test
  void acceptsEvent_userMessage_matchingUser() {
    UserMessage event = UserMessage.builder()
        .timestamp(Instant.now())
        .userId("alice")
        .severity(MessageSeverity.INFO)
        .message("Hi Alice")
        .build();
    assertThat(listener.acceptsEvent(event)).isTrue();
  }

  @Test
  void acceptsEvent_userMessage_otherUser() {
    UserMessage event = UserMessage.builder()
        .timestamp(Instant.now())
        .userId(OTHER_USER_ID)
        .severity(MessageSeverity.INFO)
        .message("Hi Bob")
        .build();
    assertThat(listener.acceptsEvent(event)).isFalse();
  }

  @Test
  void acceptsEvent_holeCardsDealt_matchingUser() {
    // HoleCardsDealt implements both TableEvent and UserEvent.
    // The UserEvent check should come first, so it's user-filtered (not broadcast).
    HoleCardsDealt event = new HoleCardsDealt(Instant.now(), 0L, "game1", "table1", "alice", 0, List.of(), List.of());
    assertThat(listener.acceptsEvent(event)).isTrue();
  }

  @Test
  void acceptsEvent_holeCardsDealt_otherUser() {
    HoleCardsDealt event = new HoleCardsDealt(Instant.now(), 0L, "game1", "table1", OTHER_USER_ID, 1, List.of(), List.of());
    assertThat(listener.acceptsEvent(event)).isFalse();
  }

  @Test
  void acceptsEvent_systemError_matchingUser() {
    SystemError event = SystemError.builder()
        .timestamp(Instant.now())
        .gameId("game1")
        .userId("alice")
        .exception(new RuntimeException("test"))
        .build();
    assertThat(listener.acceptsEvent(event)).isTrue();
  }

  @Test
  void acceptsEvent_systemError_otherUser() {
    SystemError event = SystemError.builder()
        .timestamp(Instant.now())
        .gameId("game1")
        .userId(OTHER_USER_ID)
        .exception(new RuntimeException("test"))
        .build();
    assertThat(listener.acceptsEvent(event)).isFalse();
  }

  @Test
  void acceptsEvent_systemError_nullUser() {
    SystemError event = SystemError.builder()
        .timestamp(Instant.now())
        .gameId("game1")
        .exception(new RuntimeException("test"))
        .build();
    assertThat(listener.acceptsEvent(event)).isFalse();
  }

  /** An exception here would stop the game loop from sending the event to the other players. */
  @Test
  void onEvent_socketTooSlow_closesItWithoutDisturbingTheGameLoop() throws Exception {
    WebSocketSession session = mock(WebSocketSession.class);
    doThrow(new SessionLimitExceededException("too slow", CloseStatus.SESSION_NOT_RELIABLE))
        .when(session).sendMessage(any());
    WebSocketGameListener slow = new WebSocketGameListener(ALICE, session, JsonMapper.builder().build());

    assertThatCode(() -> slow.onEvent(new GameMessage(Instant.now(), 1L, "game1", "Hello"))).doesNotThrowAnyException();

    verify(session, timeout(5_000)).close(CloseStatus.SESSION_NOT_RELIABLE);
  }
}
