package org.homepoker.websocket;

import org.homepoker.game.cash.CashGameService;
import org.homepoker.model.user.User;
import org.homepoker.security.JwtTokenService;
import org.homepoker.test.BaseIntegrationTest;
import org.homepoker.test.TestDataHelper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.io.IOException;
import java.net.URI;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class WebSocketLimitsIntegrationTest extends BaseIntegrationTest {

  @Autowired JwtTokenService jwtTokenService;
  @Autowired CashGameService cashGameService;

  private final List<Connection> opened = new ArrayList<>();
  private String gameId;
  private String token;
  private String userId;

  @BeforeEach
  void setUp() {
    // A new user each time: the message allowance is kept per user.
    User user = createUser(TestDataHelper.user("ws-" + UUID.randomUUID(), "password", "Socket"));
    token = jwtTokenService.generateToken(user);
    userId = user.id();
    gameId = cashGameService.createGame(TestDataHelper.cashGameDetails("Sockets", user)
        .withStartTime(Instant.now().plus(1, ChronoUnit.DAYS))).id();
  }

  @AfterEach
  void cleanUp() throws IOException {
    for (Connection connection : opened) {
      connection.session.close();
    }
    cashGameService.invalidateGameManagerForTest(gameId);
    cashGameRepository.deleteAll();
  }

  @Test
  void onlyPagesFromThisServerMayConnect() throws Exception {
    connect("http://localhost:" + serverPort);

    assertThatThrownBy(() -> connect("https://evil.example.com")).hasStackTraceContaining("403");
  }

  @Test
  void behindTheTunnelThePublicHttpsOriginIsThisServer() throws Exception {
    WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
    headers.setOrigin("https://localhost");
    headers.add("CF-Connecting-IP", "203.0.113.99");
    headers.add("X-Forwarded-Proto", "https");

    assertThat(connect(headers).session.isOpen()).isTrue();

    headers.setOrigin("https://evil.example.com");
    assertThatThrownBy(() -> connect(headers)).hasStackTraceContaining("403");
  }

  @Test
  void aFloodOfMessagesClosesTheSocketAndReconnectingDoesNotHelp() throws Exception {
    Connection connection = connect("http://localhost:" + serverPort);
    sendUntilClosed(connection, 500);

    assertThat(connection.closed.get(5, TimeUnit.SECONDS).getCode()).isEqualTo(CloseStatus.POLICY_VIOLATION.getCode());

    // The allowance comes back a permit at a time, so a new socket can send next to nothing.
    Connection again = connect("http://localhost:" + serverPort);
    sendUntilClosed(again, PokerWebSocketHandler.MESSAGE_BURST);
    assertThat(again.closed.get(5, TimeUnit.SECONDS).getCode()).isEqualTo(CloseStatus.POLICY_VIOLATION.getCode());
  }

  @Test
  void aMessageThatIsTooLongClosesTheSocket() throws Exception {
    Connection connection = connect("http://localhost:" + serverPort);
    connection.session.sendMessage(new TextMessage("x".repeat(PokerWebSocketHandler.MAX_MESSAGE_SIZE + 1)));

    assertThat(connection.closed.get(5, TimeUnit.SECONDS).getCode()).isEqualTo(CloseStatus.TOO_BIG_TO_PROCESS.getCode());
  }

  @Test
  void oneSocketTooManyClosesTheOldest() throws Exception {
    List<Connection> connections = new ArrayList<>();
    for (int i = 0; i <= PokerWebSocketHandler.MAX_CONNECTIONS_PER_USER; i++) {
      Connection connection = connect("http://localhost:" + serverPort);
      awaitRegistered(connection);
      connections.add(connection);
    }

    assertThat(connections.getFirst().closed.get(5, TimeUnit.SECONDS).getCode())
        .isEqualTo(CloseStatus.POLICY_VIOLATION.getCode());
    assertThat(connections.subList(1, connections.size())).allMatch(connection -> connection.session.isOpen());
  }

  @Test
  void lockingAUserClosesTheirSocketsAndKeepsThemOut() throws Exception {
    Connection connection = connect("http://localhost:" + serverPort);
    awaitRegistered(connection);

    userManager.setLocked(userId, true, "admin");

    assertThat(connection.closed.get(5, TimeUnit.SECONDS).getCode()).isEqualTo(CloseStatus.POLICY_VIOLATION.getCode());
    assertThatThrownBy(() -> connect("http://localhost:" + serverPort)).isInstanceOf(Exception.class);
  }

  @Test
  void aChangeOfRolesClosesTheSocketsSoTheClientReconnectsWithTheNewOnes() throws Exception {
    Connection connection = connect("http://localhost:" + serverPort);
    awaitRegistered(connection);

    userManager.setAdmin(userId, true, "admin");

    assertThat(connection.closed.get(5, TimeUnit.SECONDS).getCode()).isEqualTo(PokerWebSocketHandler.ROLES_CHANGED.getCode());
    assertThat(connect("http://localhost:" + serverPort).session.isOpen()).isTrue();
  }

  /** The client library answers pings by itself, as a browser does. The test heartbeat is 100 ms. */
  @Test
  void aQuietSocketThatAnswersPingsStaysOpen() throws Exception {
    Connection connection = connect("http://localhost:" + serverPort);

    assertThatThrownBy(() -> connection.closed.get(1, TimeUnit.SECONDS)).isInstanceOf(TimeoutException.class);
    assertThat(connection.session.isOpen()).isTrue();
  }

  /**
   * A client is connected as soon as the handshake is done, which can be before the server has registered the socket.
   * Sockets opened right after each other could then be registered in another order. The server reads a socket's
   * messages only after registering it, so an answer, here to a command it cannot read, means it has.
   */
  private static void awaitRegistered(Connection connection) throws Exception {
    connection.session.sendMessage(new TextMessage("{}"));
    connection.commandRefused.get(5, TimeUnit.SECONDS);
  }

  private static void sendUntilClosed(Connection connection, int max) {
    try {
      for (int i = 0; i < max && connection.session.isOpen(); i++) {
        connection.session.sendMessage(new TextMessage("{}"));
      }
    } catch (IOException | IllegalStateException e) {
      // The server closed the socket while we were sending.
    }
  }

  private Connection connect(String origin) throws Exception {
    WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
    headers.setOrigin(origin);
    return connect(headers);
  }

  private Connection connect(WebSocketHttpHeaders headers) throws Exception {
    Connection connection = new Connection();
    connection.session = new StandardWebSocketClient()
        .execute(connection, headers, URI.create("ws://localhost:" + serverPort + "/ws/games/" + gameId + "?token=" + token))
        .get(5, TimeUnit.SECONDS);
    opened.add(connection);
    return connection;
  }

  private static class Connection extends TextWebSocketHandler {
    final CompletableFuture<CloseStatus> closed = new CompletableFuture<>();
    final CompletableFuture<Void> commandRefused = new CompletableFuture<>();
    WebSocketSession session;

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
      if (message.getPayload().contains("The command could not be read.")) {
        commandRefused.complete(null);
      }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
      closed.complete(status);
    }
  }
}
