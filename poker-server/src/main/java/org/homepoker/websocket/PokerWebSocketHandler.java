package org.homepoker.websocket;

import lombok.extern.slf4j.Slf4j;
import org.homepoker.game.GameManager;
import org.homepoker.game.cash.CashGameService;
import org.homepoker.model.MessageSeverity;
import org.homepoker.model.command.GameCommand;
import org.homepoker.model.event.user.UserMessage;
import org.homepoker.security.PokerUserDetails;
import org.homepoker.security.RateLimiter;
import org.homepoker.model.user.User;
import org.homepoker.user.UserAccessChanged;
import org.springframework.context.event.EventListener;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.PongMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;

/**
 * WebSocket handler that bridges connected clients to the game engine.
 * <p>
 * On connection, a {@link WebSocketGameListener} is created and registered with the game manager
 * so the client receives real-time game events. Incoming text messages are deserialized as
 * {@link GameCommand}s, have the authenticated user injected, and are submitted to the game loop.
 * <p>
 * Each user may only hold so many sockets and send so many messages. These limits are far above
 * what the client does, so going over one closes a socket, with a code (1008) after which the
 * client does not reconnect.
 */
@Slf4j
public class PokerWebSocketHandler extends TextWebSocketHandler {

  private static final String ATTR_LISTENER = "webSocketGameListener";
  private static final String ATTR_GAME_MANAGER = "gameManager";
  private static final String ATTR_HEARTBEAT = "heartbeat";

  /** Send timeout in milliseconds */
  private static final int SEND_TIMEOUT_MS = 5_000;
  /** Buffer size limit in bytes */
  private static final int BUFFER_SIZE_LIMIT = 64 * 1024;

  /** Longest message a client may send. The longest real command is a chat message of 500 characters. */
  static final int MAX_MESSAGE_SIZE = 8 * 1024;
  /** Open sockets per user, across all games; one more closes the oldest. */
  static final int MAX_CONNECTIONS_PER_USER = 5;
  /** Messages a user may send at once, over all their sockets. After that, ten a second. */
  static final int MESSAGE_BURST = 40;

  private static final CloseStatus TOO_MANY_MESSAGES = CloseStatus.POLICY_VIOLATION.withReason("Too many messages");
  private static final CloseStatus SHUT_OUT = CloseStatus.POLICY_VIOLATION.withReason("Account locked or deleted");
  /** Not a final code: the client connects again, and then has its new roles. */
  static final CloseStatus ROLES_CHANGED = new CloseStatus(4501, "Roles changed");
  private static final CloseStatus TOO_MANY_CONNECTIONS = CloseStatus.POLICY_VIOLATION.withReason("Too many connections");

  private final RateLimiter messageLimiter = new RateLimiter(MESSAGE_BURST, Duration.ofMillis(100));
  private final UserConnections connections = new UserConnections(MAX_CONNECTIONS_PER_USER);

  private final CashGameService cashGameService;
  private final ObjectMapper objectMapper;
  private final Duration heartbeatInterval;

  public PokerWebSocketHandler(CashGameService cashGameService, ObjectMapper objectMapper, Duration heartbeatInterval) {
    this.cashGameService = cashGameService;
    this.objectMapper = objectMapper;
    this.heartbeatInterval = heartbeatInterval;
  }

  @Override
  public void afterConnectionEstablished(WebSocketSession session) throws Exception {
    PokerUserDetails userDetails = (PokerUserDetails) session.getAttributes().get(JwtHandshakeInterceptor.ATTR_USER_DETAILS);
    String gameId = (String) session.getAttributes().get(JwtHandshakeInterceptor.ATTR_GAME_ID);

    if (userDetails == null || gameId == null) {
      log.warn("WebSocket connection missing authentication attributes, closing session [{}]", session.getId());
      session.close(CloseStatus.POLICY_VIOLATION);
      return;
    }

    User user = userDetails.toUser();

    // Connecting counts as a message, so reconnecting does not get around the limit.
    if (!messageLimiter.tryAcquire(user.id())) {
      log.warn("User [{}] is over the message limit, refusing session [{}]", user.id(), session.getId());
      session.close(TOO_MANY_MESSAGES);
      return;
    }
    session.setTextMessageSizeLimit(MAX_MESSAGE_SIZE);

    // Look up the game manager
    GameManager<?> gameManager;
    try {
      gameManager = cashGameService.getGameManger(gameId);
    } catch (Exception e) {
      log.warn("WebSocket connection for unknown game [{}], closing session [{}]", gameId, session.getId());
      session.close(CloseStatus.POLICY_VIOLATION);
      return;
    }

    // Wrap the session for thread safety with backpressure
    WebSocketSession concurrentSession = new ConcurrentWebSocketSessionDecorator(session, SEND_TIMEOUT_MS, BUFFER_SIZE_LIMIT);

    // Create and register the game listener
    WebSocketGameListener listener = new WebSocketGameListener(user, concurrentSession, objectMapper);
    gameManager.addGameListener(listener);

    // Store references for later cleanup
    session.getAttributes().put(ATTR_LISTENER, listener);
    session.getAttributes().put(ATTR_GAME_MANAGER, gameManager);
    session.getAttributes().put(ATTR_HEARTBEAT, Heartbeat.start(concurrentSession, heartbeatInterval));

    for (WebSocketSession displaced : connections.add(user.id(), session)) {
      log.info("User [{}] has too many sockets, closing the oldest [{}]", user.id(), displaced.getId());
      // Closing a dead socket can block until it times out.
      Thread.startVirtualThread(() -> closeQuietly(displaced, TOO_MANY_CONNECTIONS));
    }

    log.info("WebSocket connected: user [{}], game [{}], session [{}]", user.id(), gameId, session.getId());
  }

  /** A socket keeps the roles its user had on connecting, so a change of those, a lock or a deletion closes it. */
  @EventListener
  public void userAccessChanged(UserAccessChanged change) {
    for (WebSocketSession session : connections.of(change.userId())) {
      log.info("Access of user [{}] changed, closing session [{}]", change.userId(), session.getId());
      // Closing a dead socket can block until it times out.
      Thread.startVirtualThread(() -> closeQuietly(session, change.shutOut() ? SHUT_OUT : ROLES_CHANGED));
    }
  }

  @Override
  protected void handleTextMessage(WebSocketSession session, TextMessage message) {
    PokerUserDetails userDetails = (PokerUserDetails) session.getAttributes().get(JwtHandshakeInterceptor.ATTR_USER_DETAILS);
    String gameId = (String) session.getAttributes().get(JwtHandshakeInterceptor.ATTR_GAME_ID);
    GameManager<?> gameManager = (GameManager<?>) session.getAttributes().get(ATTR_GAME_MANAGER);

    if (userDetails == null || gameManager == null) {
      return;
    }

    User user = userDetails.toUser();

    if (!messageLimiter.tryAcquire(user.id())) {
      log.warn("User [{}] is over the message limit, closing session [{}]", user.id(), session.getId());
      closeQuietly(session, TOO_MANY_MESSAGES);
      return;
    }

    try {
      // Deserialize into a tree, inject the authenticated user, then convert to the concrete command type.
      ObjectNode node = (ObjectNode) objectMapper.readTree(message.getPayload());
      node.set("user", objectMapper.valueToTree(user));
      GameCommand command = objectMapper.treeToValue(node, GameCommand.class);

      // Validate that the command targets the same game as this WebSocket connection
      if (!gameId.equals(command.gameId())) {
        sendError(session, "Command gameId [" + command.gameId() + "] does not match WebSocket game [" + gameId + "]");
        return;
      }

      gameManager.submitCommand(command);

    } catch (Exception e) {
      log.warn("Error processing WebSocket message from user [{}]: {}", user.id(), e.getMessage());
      sendError(session, "The command could not be read.");
    }
  }

  @Override
  protected void handlePongMessage(WebSocketSession session, PongMessage message) {
    if (session.getAttributes().get(ATTR_HEARTBEAT) instanceof Heartbeat heartbeat) {
      heartbeat.answered();
    }
  }

  @Override
  public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
    if (session.getAttributes().get(ATTR_HEARTBEAT) instanceof Heartbeat heartbeat) {
      heartbeat.stop();
    }
    WebSocketGameListener listener = (WebSocketGameListener) session.getAttributes().get(ATTR_LISTENER);
    GameManager<?> gameManager = (GameManager<?>) session.getAttributes().get(ATTR_GAME_MANAGER);

    if (listener != null && gameManager != null) {
      connections.remove(listener.user().id(), session);
      gameManager.removeGameListener(listener);
      log.info("WebSocket disconnected: user [{}], session [{}], status [{}]",
          listener.user().id(), session.getId(), status);
    }
  }

  @Override
  public void handleTransportError(WebSocketSession session, Throwable exception) throws Exception {
    // Ordinary: a lost network, or this server stopping.
    log.info("WebSocket transport error for session [{}]: {}", session.getId(), exception.getMessage());
    session.close(CloseStatus.SERVER_ERROR);
  }

  private static void closeQuietly(WebSocketSession session, CloseStatus status) {
    try {
      session.close(status);
    } catch (IOException e) {
      log.debug("Error closing WebSocket session [{}]", session.getId(), e);
    }
  }

  /** Goes through the listener, as the game loop and the heartbeat may be sending on this socket too. */
  private static void sendError(WebSocketSession session, String message) {
    if (session.getAttributes().get(ATTR_LISTENER) instanceof WebSocketGameListener listener) {
      listener.onEvent(UserMessage.builder()
          .timestamp(Instant.now())
          .userId(listener.user().id())
          .severity(MessageSeverity.ERROR)
          .message(message)
          .build());
    }
  }
}
