package org.homepoker.websocket;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.PingMessage;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.after;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class HeartbeatTest {

  private static final Duration INTERVAL = Duration.ofMillis(20);

  private final WebSocketSession session = mock(WebSocketSession.class);

  @BeforeEach
  void openSocket() {
    when(session.getId()).thenReturn("test");
    when(session.isOpen()).thenReturn(true);
  }

  @Test
  void aSocketThatStopsAnsweringIsClosed() throws IOException {
    Heartbeat.start(session, INTERVAL);

    verify(session, timeout(5_000)).close(CloseStatus.SESSION_NOT_RELIABLE);
    verify(session, times(Heartbeat.MAX_UNANSWERED)).sendMessage(any(PingMessage.class));
  }

  @Test
  void aSocketThatAnswersStaysOpen() throws IOException {
    AtomicReference<Heartbeat> heartbeat = new AtomicReference<>();
    doAnswer(_ -> {
      heartbeat.get().answered();
      return null;
    }).when(session).sendMessage(any());
    heartbeat.set(Heartbeat.start(session, INTERVAL));

    verify(session, timeout(5_000).atLeast(10)).sendMessage(any(PingMessage.class));
    verify(session, never()).close(any());
    heartbeat.get().stop();
  }

  @Test
  void aSocketThatCannotBePingedIsClosed() throws IOException {
    doThrow(new IOException("broken pipe")).when(session).sendMessage(any());
    Heartbeat.start(session, INTERVAL);

    verify(session, timeout(5_000)).close(CloseStatus.SESSION_NOT_RELIABLE);
  }

  @Test
  void nothingIsSentOnceStopped() throws IOException {
    Heartbeat.start(session, Duration.ofMillis(200)).stop();

    verify(session, after(400).never()).sendMessage(any());
    verify(session, never()).close(any());
  }
}
