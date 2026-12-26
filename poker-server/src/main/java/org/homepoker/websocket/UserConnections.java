package org.homepoker.websocket;

import org.springframework.web.socket.WebSocketSession;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * Each user's open sockets, oldest first, across all games.
 * <p>
 * Over the limit it is the oldest socket that goes, not the new one that is refused: a phone
 * that changes network leaves dead sockets behind, and they must not lock their owner out.
 */
final class UserConnections {

  private final int maxPerUser;
  private final ConcurrentMap<String, List<WebSocketSession>> sessionsByUser = new ConcurrentHashMap<>();

  UserConnections(int maxPerUser) {
    this.maxPerUser = maxPerUser;
  }

  /**
   * @return The sockets this one displaced, for the caller to close.
   */
  List<WebSocketSession> add(String userId, WebSocketSession session) {
    List<WebSocketSession> displaced = new ArrayList<>();
    sessionsByUser.compute(userId, (_, current) -> {
      List<WebSocketSession> sessions = current == null ? new ArrayList<>() : current;
      sessions.add(session);
      while (sessions.size() > maxPerUser) {
        displaced.add(sessions.removeFirst());
      }
      return sessions;
    });
    return displaced;
  }

  /** The user's open sockets, as they are now. */
  List<WebSocketSession> of(String userId) {
    List<WebSocketSession> open = new ArrayList<>();
    sessionsByUser.computeIfPresent(userId, (_, sessions) -> {
      open.addAll(sessions);
      return sessions;
    });
    return open;
  }

  void remove(String userId, WebSocketSession session) {
    sessionsByUser.computeIfPresent(userId, (_, sessions) -> {
      sessions.remove(session);
      return sessions.isEmpty() ? null : sessions;
    });
  }
}
