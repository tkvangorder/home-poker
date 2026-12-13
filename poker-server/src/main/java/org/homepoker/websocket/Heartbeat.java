package org.homepoker.websocket;

import lombok.extern.slf4j.Slf4j;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.PingMessage;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Pings one socket at a fixed interval, for two reasons: Cloudflare closes a socket that carries
 * nothing for 100 seconds, which a quiet table easily does, and a client that vanished without
 * closing (a phone losing its network) is only noticed because it stops answering.
 * <p>
 * Browsers answer pings by themselves; the client has no code for this. Each socket has its own
 * virtual thread, so one that blocks on a dead connection holds up nobody else.
 */
@Slf4j
final class Heartbeat {

  /** Pings in a row that may go unanswered before the socket is given up. */
  static final int MAX_UNANSWERED = 2;

  private final WebSocketSession session;
  private final Duration interval;
  private final AtomicInteger unanswered = new AtomicInteger();
  private final Thread thread;

  private Heartbeat(WebSocketSession session, Duration interval) {
    this.session = session;
    this.interval = interval;
    this.thread = Thread.ofVirtual().name("ws-heartbeat-" + session.getId()).unstarted(this::run);
  }

  /**
   * @param session Must allow sending from several threads.
   */
  static Heartbeat start(WebSocketSession session, Duration interval) {
    Heartbeat heartbeat = new Heartbeat(session, interval);
    heartbeat.thread.start();
    return heartbeat;
  }

  void answered() {
    unanswered.set(0);
  }

  void stop() {
    // When the heartbeat itself closes the socket, this is called from within that close.
    if (Thread.currentThread() != thread) {
      thread.interrupt();
    }
  }

  private void run() {
    try {
      while (true) {
        Thread.sleep(interval);
        if (!session.isOpen()) {
          return;
        }
        if (unanswered.getAndIncrement() >= MAX_UNANSWERED) {
          log.info("WebSocket session [{}] stopped answering, closing it", session.getId());
          close();
          return;
        }
        session.sendMessage(new PingMessage());
      }
    } catch (InterruptedException e) {
      // The socket closed.
    } catch (IOException | RuntimeException e) {
      log.debug("Could not ping WebSocket session [{}], closing it", session.getId(), e);
      close();
    }
  }

  private void close() {
    try {
      session.close(CloseStatus.SESSION_NOT_RELIABLE);
    } catch (IOException | RuntimeException e) {
      log.debug("Error closing WebSocket session [{}]", session.getId(), e);
    }
  }
}
