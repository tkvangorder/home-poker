package org.homepoker.game;

import lombok.extern.slf4j.Slf4j;
import org.homepoker.game.table.TableManager;
import org.homepoker.game.table.TableUtils;
import org.homepoker.game.table.TexasHoldemTableManager;
import org.homepoker.model.event.GameEvent;
import org.homepoker.model.event.PokerEvent;
import org.homepoker.model.event.SystemError;
import org.homepoker.model.event.TableEvent;
import org.homepoker.model.event.UserEvent;
import org.homepoker.model.event.game.*;
import org.homepoker.model.event.table.TableStatusChanged;
import org.homepoker.model.event.user.GameSnapshot;
import org.homepoker.model.event.user.PlayerContact;
import org.homepoker.model.event.user.ProfilePictures;
import org.homepoker.model.event.user.UserMessage;
import org.homepoker.lib.exception.ValidationException;
import org.homepoker.model.MessageSeverity;
import org.homepoker.model.command.*;
import org.homepoker.model.game.*;
import org.homepoker.model.game.cash.CashGame;
import org.homepoker.security.SecurityUtilities;
import org.homepoker.user.SystemUsers;
import org.homepoker.user.UserManager;

import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;
import org.homepoker.poker.Deck;

@Slf4j
public abstract class GameManager<T extends Game<T>> {

  /**
   * Unbounded, lock-free queue for commands submitted from any number of producer threads
   * and drained by a single consumer (the game loop thread).
   */
  private final ConcurrentLinkedQueue<GameCommand> pendingCommands = new ConcurrentLinkedQueue<>();

  /**
   * Sockets connect and disconnect on their own threads while the game loop is sending events, so this list must
   * tolerate changes during iteration.
   */
  private final List<GameListener> gameListeners = new CopyOnWriteArrayList<>();

  /**
   * Active-listener ref count keyed by userId. Mutated only on the game-loop thread,
   * via {@link PlayerConnectedCommand} / {@link PlayerDisconnectedCommand} processing.
   * The transition from absent/0 to 1 emits {@code PlayerReconnected} (when a Player
   * record exists); the transition from 1 to 0 emits {@code PlayerDisconnected}.
   */
  private final Map<String, Integer> activeListenerCounts = new HashMap<>();

  /**
   * Per-table manager instances. Each table has its own manager that owns the Table reference and transient state (e.g. Deck).
   */
  private final NavigableMap<String, TableManager<T>> tableManagers = new TreeMap<>();

  /**
   * The current game state that is being managed by this game manager. Changes to the game state are completely
   * encapsulated within the processGameTick method. An atomic boolean is used to ensure that only one game tick is
   * processed at a time.
   */
  private T game;

  private final GameSettings gameSettings;
  private final UserManager userManager;
  private final SecurityUtilities securityUtilities;

  /**
   * This is an atomic boolean that is used to ensure that only one game tick is processed at a time.
   */
  private final AtomicBoolean tickLock = new AtomicBoolean(false);

  /**
   * Game-stream sequence counter. Stamps non-Table {@link GameEvent}s at fan-out so the
   * client can detect gaps in the game-level stream. Per-table events use the table's own
   * counter on {@link TableManager}. {@link UserEvent}s are excluded from numbering.
   */
  private final AtomicLong gameStreamSeq = new AtomicLong(0);

  /**
   * Flag set by the StartGame command, consumed by transitionGame to trigger SEATING->ACTIVE.
   */
  private boolean startGameRequested;

  /**
   * Flag set by the EndGame command when game is ACTIVE, triggers two-phase shutdown
   * (PAUSE_AFTER_HAND on all tables, then COMPLETED when all tables are PAUSED).
   */
  private boolean endGameRequested;

  /**
   * Flag set by the PauseGame command, triggers two-phase pause
   * (PAUSE_AFTER_HAND on all tables, then PAUSED when all tables are PAUSED).
   */
  private boolean pauseGameRequested;

  /**
   * Looks up every user's profile picture file ID (user ID to file ID). Supplied by
   * whoever creates the manager; until then nobody has a picture.
   */
  private Supplier<Map<String, String>> profilePictureLookup = Map::of;

  public void setProfilePictureLookup(Supplier<Map<String, String>> profilePictureLookup) {
    this.profilePictureLookup = profilePictureLookup;
  }

  public GameManager(T game, UserManager userManager, SecurityUtilities securityUtilities) {
    this.game = game;
    this.userManager = userManager;
    this.securityUtilities = securityUtilities;
    // TODO, as we add other game types, we can switch on game.type() to determine which table manager to use.
    this.gameSettings = initialGameSettings();

    // The disconnect grace timer lives only in memory — after a server restart every
    // player gets a fresh window. (We never persist activeListenerCounts either, so on
    // restart all players look "connected"; clearing disconnectedAt keeps the model
    // consistent with that.)
    for (Player player : game.players().values()) {
      player.disconnectedAt(null);
    }

    // A game read back from storage has a separate copy of each seated player inside the
    // seat. Game-level code (buy-ins) changes the player in game.players() while table code
    // reads the one in the seat, so they must be the same object or the two drift apart:
    // a rebuy would never reach the table.
    for (Table table : game.tables().values()) {
      if (table.seats() == null) {
        continue;
      }
      for (Seat seat : table.seats()) {
        Player seated = seat.player();
        Player player = seated == null ? null : game.players().get(seated.userId());
        if (player != null) {
          seat.player(player);
        }
      }
    }

    resumeAfterRestart(game);

    // Create table managers for any existing tables (handles persistence reload + deck recovery)
    for (Table table : game.tables().values()) {
      tableManagers.put(table.id(), createTableManagerForExistingTable(table));
    }
  }

  /**
   * Makes up for what a stored game loses while the server is down: time, and a pause that was
   * still waiting for hands to finish.
   */
  private void resumeAfterRestart(T game) {
    Instant now = Instant.now();
    for (Table table : game.tables().values()) {
      // Nobody could act while the server was down, and everyone has yet to reconnect. Without a
      // fresh timer the player to act would be timed out by the first tick.
      if (table.actionDeadline() != null) {
        table.actionDeadline(latest(table.actionDeadline(), now.plusSeconds(gameSettings.actionTimeSeconds())));
      }
      if (table.rebuyDeadline() != null) {
        table.rebuyDeadline(latest(table.rebuyDeadline(), now.plusSeconds(gameSettings.predealTimeSeconds())));
      }
    }

    // The tables of an active game only stop because a pause or an end was asked for, and that
    // request is not stored. Without it the game would stay active with no table playing. An end
    // comes back as a pause, from which an admin can end the game or resume it.
    if (game.status() == GameStatus.ACTIVE && !game.tables().isEmpty()
        && game.tables().values().stream().noneMatch(table -> table.status() == Table.Status.PLAYING)) {
      pauseGameRequested = true;
    }
  }

  private static Instant latest(Instant a, Instant b) {
    return a.isAfter(b) ? a : b;
  }

  /**
   * Register a listener for game events. Each invocation appends a separate listener
   * instance — multi-socket-per-user is supported by ref-counting connections rather than
   * collapsing them. The first active listener for a user that already has a Player record
   * triggers a {@code PlayerReconnected} event; subsequent listeners for the same user do
   * not emit additional events.
   */
  public void addGameListener(GameListener listener) {
    gameListeners.add(listener);
    submitCommand(new PlayerConnectedCommand(game.id(), listener.userId(),
        listener instanceof UserGameListener userListener ? userListener.user() : null));
  }

  /**
   * Remove a single listener instance. If this was the last active listener for the user,
   * a {@code PlayerDisconnected} event will be emitted on the next tick.
   */
  public void removeGameListener(GameListener listener) {
    if (gameListeners.remove(listener)) {
      submitCommand(new PlayerDisconnectedCommand(game.id(), listener.userId()));
    }
  }

  /**
   * Remove every listener associated with the given user id. One
   * {@code PlayerDisconnectedCommand} is queued per removed listener so the ref-count
   * decrements track the actual number of removals, and the eventual transition to 0
   * fires exactly one {@code PlayerDisconnected} event.
   */
  public void removeGameListenersByUserId(String userId) {
    // Defense in depth: never evict the EventRecorder's synthetic identity. A real user with
    // this id cannot exist (registration enforces email-format on the id), but if some
    // future code path passes the reserved id here, we refuse silently.
    if (SystemUsers.EVENT_RECORDER_ID.equals(userId)) {
      return;
    }

    int removed = 0;
    for (GameListener listener : gameListeners) {
      if (userId.equals(listener.userId()) && gameListeners.remove(listener)) {
        removed++;
      }
    }
    for (int i = 0; i < removed; i++) {
      submitCommand(new PlayerDisconnectedCommand(game.id(), userId));
    }
  }

  /**
   * Current game-stream seq (the most recent value assigned). {@code 0} means none assigned yet.
   */
  public long currentGameStreamSeq() {
    return gameStreamSeq.get();
  }

  protected final T game() {
    return game;
  }

  /**
   * Test-only accessor — do not use outside test fixtures. Exposed so integration tests
   * can mutate or inspect the in-memory game state directly when driving rare branches
   * (e.g., forcing {@code GameStatus.COMPLETED} without ticking through the full lifecycle).
   */
  public T gameForTestOnly() {
    return game;
  }

  public String gameId() {
    return game.id();
  }

  public GameStatus gameStatus() {
    return game.status();
  }

  protected UserManager userManager() {
    return userManager;
  }

  protected SecurityUtilities securityUtilities() {
    return securityUtilities;
  }

  public void submitCommand(GameCommand command) {
    pendingCommands.offer(command);
  }

  public void processGameTick() {

    if (!tickLock.compareAndSet(false, true)) {
      // Any additional virtual threads should simply return if there is already a game tick in progress.
      return;
    }
    try {
      GameContext gameContext = new GameContext(gameSettings());

      // Process queued Commands. Snapshot what's currently in the queue; commands offered
      // mid-drain are picked up on the next tick.
      List<GameCommand> commands = new ArrayList<>();
      for (GameCommand drained = pendingCommands.poll(); drained != null; drained = pendingCommands.poll()) {
        commands.add(drained);
      }

      for (GameCommand command : commands) {
        log.debug("Processing command: [{}]", command);
        try {
          applyCommand(command, game, gameContext);
        } catch (ValidationException e) {
          gameContext.queueEvent(UserMessage.builder()
              .timestamp(Instant.now())
              .userId(command.user().id())
              .severity(MessageSeverity.ERROR)
              .message(e.getMessage())
              .build());
        } catch (RuntimeException e) {
          log.error("An error occurred while while processing command [{}].\n{}", command, e.getMessage(), e);
          SystemError.SystemErrorBuilder builder = SystemError.builder()
              .timestamp(Instant.now())
              .gameId(command.gameId())
              .userId(command.user().id())
              .exception(e);
          if (command instanceof TableCommand tableCommand) {
            builder.tableId(tableCommand.tableId());
          }
          gameContext.queueEvent(builder.build());
        }
      }

      // Evict players whose disconnect grace period has elapsed. Runs after commands
      // (so a same-tick LeaveGame wins over an eviction) and before transitionGame
      // (so the rebalancing logic sees the post-eviction seat layout).
      sweepDisconnectedPlayers(game, gameContext);

      transitionGame(game, gameContext);

      if (game.status() == GameStatus.ACTIVE || game.status() == GameStatus.BALANCING || game.status() == GameStatus.PAUSED) {
        // If the game is active or paused, there are active threads firing for each "tick", we want to periodically
        // save the in-memory state of the game to the database.

        //noinspection DataFlowIssue
        if (gameContext.forceUpdate() || game.lastModified() == null ||
            game.lastModified().plusSeconds(gameSettings().saveIntervalSeconds()).isBefore(Instant.now())) {
          game = saveGame();
        }
      } else {
        // If the game is not active or paused, we can save the game state to the database immediately.
        game = saveGame();
      }

      // Stamp every accumulated event in deterministic order, then publish.
      // Stamping happens at fan-out (rather than at construction) so all listeners observe
      // the same sequence number for the same event. We stamp regardless of whether listeners
      // are present so the seq advances consistently — that keeps client recovery correct
      // even when a single listener disconnects mid-stream and a snapshot is taken later.
      List<PokerEvent> stamped = new ArrayList<>(gameContext.events().size());
      for (PokerEvent event : gameContext.events()) {
        stamped.add(stampEvent(event));
      }

      if (!gameListeners.isEmpty()) {
        for (PokerEvent event : stamped) {
          if (log.isDebugEnabled()) {
            log.debug("Sending event: {}", describeForLog(event));
          }
          for (GameListener listener : gameListeners) {
            if (listener.acceptsEvent(event)) {
              listener.onEvent(event);
            }
          }
        }
      }
    } finally {
      // Release the lock
      tickLock.set(false);
    }
  }

  /**
   * Says which event this is, but nothing of what is in it: besides the hole cards themselves,
   * a showdown result or the description of a hand gives them away.
   */
  private static String describeForLog(PokerEvent event) {
    StringBuilder description = new StringBuilder(event.eventType());
    if (event instanceof GameEvent gameEvent) {
      description.append(" game=").append(gameEvent.gameId()).append(" seq=").append(gameEvent.sequenceNumber());
    }
    if (event instanceof TableEvent tableEvent) {
      description.append(" table=").append(tableEvent.tableId());
    }
    if (event instanceof UserEvent userEvent) {
      description.append(" user=").append(userEvent.userId());
    }
    return description.toString();
  }

  /**
   * Stamps an event with the appropriate sequence number (game stream, the table's own
   * stream, or {@code 0} for {@link UserEvent}). Returns the stamped copy. Game-loop thread only.
   * <p>
   * Type-precedence matters: {@link UserEvent} is checked first because {@code HoleCardsDealt}
   * is both a {@code TableEvent} and a {@code UserEvent} — it must not be stamped (the
   * client gap-detection logic ignores {@code UserEvent}s).
   */
  private PokerEvent stampEvent(PokerEvent event) {
		switch (event) {
			case UserEvent userEvent -> {
				// UserEvents (including HoleCardsDealt) are not part of gap detection.
				return event;
				// UserEvents (including HoleCardsDealt) are not part of gap detection.
			}
			case TableEvent tableEvent -> {
				TableManager<T> tm = tableManagers.get(tableEvent.tableId());
				if (tm == null) {
					// Defensive: should not happen for an emitted table event, but don't crash.
					return event;
				}
				long seq = tm.nextStreamSeq();
				return tableEvent.withSequenceNumber(seq);
			}
			case GameEvent gameEvent -> {
				long seq = gameStreamSeq.incrementAndGet();
				return gameEvent.withSequenceNumber(seq);
			}
			default -> {
        // Plain PokerEvent (e.g., SystemError) is filtered per-user, no seq.
        return event;
			}
		}
  }

  /**
   * Save the current in-memory game state to the underlying database. This delegates to each subclass as the
   * persistence mechanism is different for each game type.
   *
   * @return The game state that was saved.
   */
  public final T saveGame() {
    return persistGameState(game);
  }

  /**
   * Stops this game for good and saves it, so a restarted server carries on from exactly what the
   * players last saw. Commands that have not been processed yet are dropped.
   *
   * @param timeout How long to wait for a tick that is still running
   * @return false if that tick did not finish in time. The game is then not saved, as its state may be half changed;
   * the last periodic save stands.
   */
  public final boolean stopAndSave(Duration timeout) throws InterruptedException {
    long deadline = System.nanoTime() + timeout.toNanos();
    // The lock is never released: that is what stops any later tick.
    while (!tickLock.compareAndSet(false, true)) {
      if (System.nanoTime() >= deadline) {
        return false;
      }
      Thread.sleep(10);
    }
    game = saveGame();
    return true;
  }

  protected GameSettings gameSettings() {
    return gameSettings;
  }

  /**
   * The settings this game runs with. Called once, from the constructor, so an override must
   * not depend on the subclass's own fields. Tests override it to take the timed pauses out.
   */
  protected GameSettings initialGameSettings() {
    return GameSettings.TEXAS_HOLDEM_SETTINGS;
  }

  protected NavigableMap<String, TableManager<T>> tableManagers() {
    return tableManagers;
  }

  protected abstract T persistGameState(T game);

  /**
   * Hook for tests to inject a deterministic deck. Default returns {@code Deck::new}
   * (production behavior — random shuffle). Overrides should return a fresh supplier
   * if they need per-hand control.
   */
  protected Supplier<Deck> deckSupplier() {
    return Deck::new;
  }

  protected TableManager<T> createTableManager(String tableId) {
    return TexasHoldemTableManager.forNewTable(tableId, gameSettings, deckSupplier());
  }

  /**
   * Creates a table manager for an existing (persisted) table, recovering transient state if mid-hand.
   */
  protected TableManager<T> createTableManagerForExistingTable(Table table) {
    return TexasHoldemTableManager.forExistingTable(table, gameSettings, deckSupplier());
  }

  /**
   * This method handles state transitions (at the game level)
   *
   * @param gameContext The current game context
   */
  protected final void transitionGame(T game, GameContext gameContext) {

    switch (game.status()) {
      case SCHEDULED -> transitionFromScheduled(game, gameContext);
      case SEATING -> transitionFromSeating(game, gameContext);
      case ACTIVE -> transitionFromActive(game, gameContext);
      case BALANCING -> transitionFromBalancing(game, gameContext);
      case PAUSED -> transitionFromPaused(game, gameContext);
      case COMPLETED -> { /* Terminal state, no transitions */ }
    }
  }

  private void transitionFromScheduled(T game, GameContext gameContext) {
    if (game.startTime().minusSeconds(gameSettings().seatingTimeSeconds()).isBefore(Instant.now())) {
      GameStatus oldStatus = game.status();
      game.status(GameStatus.SEATING);

      // Use GameStateTransitions to create tables and distribute players
      GameStateTransitions.resetSeating(game, gameContext, tableManagers, this::createTableManager);

      // Set all table statuses to PAUSED (tables don't start playing until ACTIVE)
      for (Table table : game.tables().values()) {
        table.status(Table.Status.PAUSED);
      }

      gameContext.queueEvent(new GameStatusChanged(Instant.now(), 0L, game.id(), oldStatus, GameStatus.SEATING));
      gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Seating is now open."));
      gameContext.forceUpdate(true);
    }
  }

  private void transitionFromSeating(T game, GameContext gameContext) {
    if (startGameRequested && countOfSeatedPlayers(game) >= 2 && !game.startTime().isAfter(Instant.now())) {
      startGameRequested = false;
      GameStatus oldStatus = game.status();
      game.status(GameStatus.ACTIVE);
      refreshDisconnectGraceTimestamps(game);

      // Set all tables to PLAYING
      for (Table table : game.tables().values()) {
        Table.Status oldTableStatus = table.status();
        table.status(Table.Status.PLAYING);
        gameContext.queueEvent(new TableStatusChanged(Instant.now(), 0L, game.id(), table.id(), oldTableStatus, Table.Status.PLAYING));
      }

      gameContext.queueEvent(new GameStatusChanged(Instant.now(), 0L, game.id(), oldStatus, GameStatus.ACTIVE));
      gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Game is now active."));
      gameContext.forceUpdate(true);
    }
  }

  private void transitionFromActive(T game, GameContext gameContext) {
    // Transition each table
    for (TableManager<T> tm : tableManagers.values()) {
      tm.transitionTable(game, gameContext);
    }

    // Check if all tables are paused (two-phase pause/end detection)
    if (allTablesPaused(game)) {
      if (endGameRequested) {
        endGameRequested = false;
        pauseGameRequested = false;
        GameStatus oldStatus = game.status();
        game.status(GameStatus.COMPLETED);
        gameContext.queueEvent(new GameStatusChanged(Instant.now(), 0L, game.id(), oldStatus, GameStatus.COMPLETED));
        gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Game has ended."));
        gameContext.forceUpdate(true);
      } else if (pauseGameRequested) {
        pauseGameRequested = false;
        GameStatus oldStatus = game.status();
        game.status(GameStatus.PAUSED);
        gameContext.queueEvent(new GameStatusChanged(Instant.now(), 0L, game.id(), oldStatus, GameStatus.PAUSED));
        gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Game is now paused."));
        gameContext.forceUpdate(true);
      }
      return;
    }

    // Check if we need to create a new table for overflow
    checkForNewTable(game);

    // Immediately relocate lone players (1-player tables) to any table with an
    // available seat, without disrupting in-progress hands at other tables.
    if (!pauseGameRequested && !endGameRequested) {
      relocateLonePlayers(game, gameContext);
    }

    // Check if tables need rebalancing (only when no pause/end is pending)
    if (!pauseGameRequested && !endGameRequested && tablesNeedBalancing(game)) {
      GameStatus oldStatus = game.status();
      game.status(GameStatus.BALANCING);

      // Signal all tables to finish their current hand
      for (Table table : game.tables().values()) {
        if (table.status() == Table.Status.PLAYING) {
          table.status(Table.Status.PAUSE_AFTER_HAND);
          gameContext.queueEvent(new TableStatusChanged(Instant.now(), 0L, game.id(), table.id(), Table.Status.PLAYING, Table.Status.PAUSE_AFTER_HAND));
        }
      }

      gameContext.queueEvent(new GameStatusChanged(Instant.now(), 0L, game.id(), oldStatus, GameStatus.BALANCING));
      gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Balancing tables after current hands complete."));
      gameContext.forceUpdate(true);
    }
  }

  private void transitionFromBalancing(T game, GameContext gameContext) {
    // Continue transitioning tables so hands can finish
    for (TableManager<T> tm : tableManagers.values()) {
      tm.transitionTable(game, gameContext);
    }

    if (!allTablesPaused(game)) {
      return;
    }

    // All tables are paused — check if pause/end was requested during balancing
    if (endGameRequested) {
      endGameRequested = false;
      pauseGameRequested = false;
      GameStatus oldStatus = game.status();
      game.status(GameStatus.COMPLETED);
      gameContext.queueEvent(new GameStatusChanged(Instant.now(), 0L, game.id(), oldStatus, GameStatus.COMPLETED));
      gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Game has ended."));
      gameContext.forceUpdate(true);
      return;
    }
    if (pauseGameRequested) {
      pauseGameRequested = false;
      GameStatus oldStatus = game.status();
      game.status(GameStatus.PAUSED);
      gameContext.queueEvent(new GameStatusChanged(Instant.now(), 0L, game.id(), oldStatus, GameStatus.PAUSED));
      gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Game is now paused."));
      gameContext.forceUpdate(true);
      return;
    }

    // Redistribute players across tables
    redistributePlayers(game, gameContext);

    // Transition back to ACTIVE
    GameStatus oldStatus = game.status();
    game.status(GameStatus.ACTIVE);

    for (Table table : game.tables().values()) {
      Table.Status oldTableStatus = table.status();
      table.status(Table.Status.PLAYING);
      gameContext.queueEvent(new TableStatusChanged(Instant.now(), 0L, game.id(), table.id(), oldTableStatus, Table.Status.PLAYING));
    }

    gameContext.queueEvent(new GameStatusChanged(Instant.now(), 0L, game.id(), oldStatus, GameStatus.ACTIVE));
    gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Tables balanced. Game resumed."));
    gameContext.forceUpdate(true);
  }

  private void transitionFromPaused(T game, GameContext gameContext) {
    // Paused is a stable state. Transitions out of PAUSED are handled by commands (ResumeGame, EndGame).
  }

  protected final void applyCommand(GameCommand command, T game, GameContext gameContext) {

    if (command instanceof TableCommand tableCommand) {
      TableManager<T> tm = tableManagers.get(tableCommand.tableId());
      if (tm == null) {
        throw new ValidationException("Table not found: " + tableCommand.tableId());
      }
      tm.applyCommand(command, game, gameContext);
      return;
    }
    switch (command) {
      case EndGame gameCommand -> endGame(gameCommand, game, gameContext);
      case StartGame gameCommand -> startGame(gameCommand, game, gameContext);
      case PauseGame gameCommand -> pauseGame(gameCommand, game, gameContext);
      case ResumeGame gameCommand -> resumeGame(gameCommand, game, gameContext);
      case BuyIn gameCommand -> buyIn(gameCommand, game, gameContext);
      case LeaveGame gameCommand -> leaveGame(gameCommand, game, gameContext);
      case GiveUpSeat gameCommand -> giveUpSeat(gameCommand, game, gameContext);
      case ImBack gameCommand -> imBack(gameCommand, game, gameContext);
      case GetGameState gameCommand -> getGameState(gameCommand, game, gameContext);
      case GetProfilePictures gameCommand -> getProfilePictures(gameCommand, game, gameContext);
      case SendChatMessage gameCommand -> sendChatMessage(gameCommand, game, gameContext);
      case PlayerConnectedCommand cmd -> handlePlayerConnected(cmd, gameContext);
      case PlayerDisconnectedCommand cmd -> handlePlayerDisconnected(cmd, gameContext);
      case AdminViewingReplayCommand cmd -> handleAdminViewingReplay(cmd, gameContext);
      default ->
        // Allow the subclass to handle any commands that are specific to child game manager.
          applyGameSpecificCommand(command, game, gameContext);
    }
  }

  /**
   * Increment the active-listener ref count for the user. The transition from
   * absent (or 0) to 1 emits {@link PlayerReconnected} when a Player record already
   * exists for the user. If no Player record exists yet (e.g., admin observer or a
   * brand-new connection that has not yet submitted JoinGame) no event is emitted —
   * the {@code JoinGame} path is responsible for {@code PlayerJoined}. The same 0→1
   * transition clears any pending {@code disconnectedAt} timestamp on the Player so
   * the grace-period sweep does not evict a reconnected user.
   * <p>
   * Every connection also refreshes the game's copy of the user, so names and contact
   * details changed in the profile since the player joined take effect here.
   */
  private void handlePlayerConnected(PlayerConnectedCommand cmd, GameContext gameContext) {
    String userId = cmd.connectedUserId();
    int newCount = activeListenerCounts.merge(userId, 1, Integer::sum);
    Player player = game.players().get(userId);
    if (player != null && cmd.currentUser() != null && !cmd.currentUser().equals(player.user())) {
      player.user(cmd.currentUser());
      gameContext.forceUpdate(true);
    }
    if (newCount == 1) {
      if (player != null) {
        player.disconnectedAt(null);
        gameContext.queueEvent(new PlayerReconnected(
            Instant.now(), 0L, game.id(), userId));
      }
    }
  }

  /**
   * Decrement the active-listener ref count for the user. The transition from 1 to 0
   * emits {@link PlayerDisconnected} and stamps {@code Player.disconnectedAt} so the
   * grace-period sweep can evict the player after {@code disconnectGraceSeconds}
   * elapse without a reconnect. Stale decrements (no entry, or non-positive count)
   * are ignored defensively.
   */
  private void handlePlayerDisconnected(PlayerDisconnectedCommand cmd, GameContext gameContext) {
    String userId = cmd.disconnectedUserId();
    Integer current = activeListenerCounts.get(userId);
    if (current == null || current <= 0) {
      return;
    }
    int newCount = current - 1;
    if (newCount == 0) {
      activeListenerCounts.remove(userId);
      Player player = game.players().get(userId);
      if (player != null) {
        player.disconnectedAt(Instant.now());
      }
      gameContext.queueEvent(new PlayerDisconnected(
          Instant.now(), 0L, game.id(), userId));
    } else {
      activeListenerCounts.put(userId, newCount);
    }
  }

  /**
   * Handle an {@link AdminViewingReplayCommand} by emitting an {@link AdminViewingReplay}
   * broadcast warning. The REST endpoint already gates on {@code @PreAuthorize}, but
   * commands do not trust callers — verify the user has admin role before emitting.
   */
  private void handleAdminViewingReplay(AdminViewingReplayCommand cmd, GameContext gameContext) {
    if (!SecurityUtilities.userIsAdmin(cmd.user())) {
      log.warn("Refusing AdminViewingReplayCommand from non-admin user [{}]", cmd.user().id());
      return;
    }
    gameContext.queueEvent(new AdminViewingReplay(
        Instant.now(),
        0L,
        game.id(),
        cmd.user().id(),
        cmd.user().alias(),
        cmd.tableId(),
        cmd.handNumber()
    ));
  }

  private void endGame(EndGame gameCommand, T game, GameContext gameContext) {
    if (game.status() == GameStatus.COMPLETED) {
      throw new ValidationException("This game has already completed.");
    }
    if (!SecurityUtilities.userIsAdmin(gameCommand.user())) {
      throw new ValidationException("Only an admin can end a game.");
    }

    if (game.status() == GameStatus.ACTIVE || game.status() == GameStatus.BALANCING) {
      // Two-phase shutdown: signal tables to pause after current hand
      endGameRequested = true;
      for (Table table : game.tables().values()) {
        if (table.status() == Table.Status.PLAYING) {
          table.status(Table.Status.PAUSE_AFTER_HAND);
          gameContext.queueEvent(new TableStatusChanged(Instant.now(), 0L, game.id(), table.id(), Table.Status.PLAYING, Table.Status.PAUSE_AFTER_HAND));
        }
      }
      gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Game ending after current hands complete."));
    } else {
      // For SCHEDULED, SEATING, PAUSED: transition immediately to COMPLETED
      GameStatus oldStatus = game.status();
      game.status(GameStatus.COMPLETED);
      gameContext.queueEvent(new GameStatusChanged(Instant.now(), 0L, game.id(), oldStatus, GameStatus.COMPLETED));
      gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Game has ended."));
    }
    gameContext.forceUpdate(true);
  }

  private void startGame(StartGame gameCommand, T game, GameContext gameContext) {
    if (game.status() != GameStatus.SEATING) {
      throw new ValidationException("The game can only be started when in SEATING state.");
    }
    if (!SecurityUtilities.userIsAdmin(gameCommand.user())) {
      throw new ValidationException("Only an admin can start a game.");
    }
    if (countOfSeatedPlayers(game) < 2) {
      throw new ValidationException("At least 2 seated players are required to start the game.");
    }
    startGameRequested = true;
  }

  private void pauseGame(PauseGame gameCommand, T game, GameContext gameContext) {
    if (game.status() != GameStatus.ACTIVE && game.status() != GameStatus.BALANCING) {
      throw new ValidationException("The game can only be paused when it is active.");
    }
    if (!SecurityUtilities.userIsAdmin(gameCommand.user())) {
      throw new ValidationException("Only an admin can pause a game.");
    }

    pauseGameRequested = true;
    for (Table table : game.tables().values()) {
      if (table.status() == Table.Status.PLAYING) {
        table.status(Table.Status.PAUSE_AFTER_HAND);
        gameContext.queueEvent(new TableStatusChanged(Instant.now(), 0L, game.id(), table.id(), Table.Status.PLAYING, Table.Status.PAUSE_AFTER_HAND));
      }
    }
    gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Game pausing after current hands complete."));
  }

  private void resumeGame(ResumeGame gameCommand, T game, GameContext gameContext) {
    if (game.status() != GameStatus.PAUSED) {
      throw new ValidationException("The game can only be resumed when it is paused.");
    }
    if (!SecurityUtilities.userIsAdmin(gameCommand.user())) {
      throw new ValidationException("Only an admin can resume a game.");
    }

    GameStatus oldStatus = game.status();
    game.status(GameStatus.ACTIVE);
    refreshDisconnectGraceTimestamps(game);

    for (Table table : game.tables().values()) {
      Table.Status oldTableStatus = table.status();
      table.status(Table.Status.PLAYING);
      gameContext.queueEvent(new TableStatusChanged(Instant.now(), 0L, game.id(), table.id(), oldTableStatus, Table.Status.PLAYING));
    }

    gameContext.queueEvent(new GameStatusChanged(Instant.now(), 0L, game.id(), oldStatus, GameStatus.ACTIVE));
    gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), "Game resumed."));
    gameContext.forceUpdate(true);
  }

  private void buyIn(BuyIn gameCommand, T game, GameContext gameContext) {
    GameStatus status = game.status();
    if (status != GameStatus.SEATING && status != GameStatus.ACTIVE && status != GameStatus.PAUSED) {
      throw new ValidationException("Buy-ins are only allowed during SEATING, ACTIVE, or PAUSED states.");
    }

    Player player = game.players().get(gameCommand.user().id());
    if (player == null) {
      throw new ValidationException("You have not joined this game.");
    }

    int maxBuyIn = getMaxBuyIn(game);
    if (gameCommand.amount() <= 0) {
      throw new ValidationException("Buy-in amount must be positive.");
    }

    int currentChips = player.chipCount();
    int newChipCount = currentChips + gameCommand.amount();
    if (newChipCount > maxBuyIn) {
      throw new ValidationException("Buy-in would bring chip count to " + newChipCount + ", which exceeds the maximum of " + maxBuyIn + ".");
    }
    player.chipCount(newChipCount);

    int currentBuyInTotal = player.buyInTotal();
    player.buyInTotal(currentBuyInTotal + gameCommand.amount());

    if (player.status() == PlayerStatus.AWAY || player.status() == PlayerStatus.BUYING_IN) {
      // A seated player who was marked away for timing out is back.
      boolean wasSeatedAway = player.status() == PlayerStatus.AWAY && player.tableId() != null;
      player.status(PlayerStatus.ACTIVE);
      player.awayTimeouts(0);
      if (wasSeatedAway) {
        gameContext.queueEvent(new PlayerAwayChanged(Instant.now(), 0L, game.id(), player.userId(), false));
      }
    }

    // If the player is not yet seated at a table, seat them now that they have chips
    if (player.tableId() == null) {
      String tableId = GameUtils.assignPlayerToTableWithFewestPlayers(player, game, gameSettings().numberOfSeats());
      if (tableId != null) {
        gameContext.queueEvent(new PlayerSeated(Instant.now(), 0L, game.id(), player.userId(), tableId));
      }
    }

    gameContext.queueEvent(new PlayerBuyIn(Instant.now(), 0L, game.id(), player.userId(), gameCommand.amount(), newChipCount));
    gameContext.forceUpdate(true);
  }

  private void leaveGame(LeaveGame gameCommand, T game, GameContext gameContext) {
    GameStatus status = game.status();
    if (status == GameStatus.COMPLETED) {
      throw new ValidationException("This game has already completed.");
    }

    Player player = game.players().get(gameCommand.user().id());
    if (player == null) {
      throw new ValidationException("You have not joined this game.");
    }

    String alias = player.user().alias();
    removePlayerFromGame(player, game, gameContext,
        alias + " will leave after the current hand.",
        alias + " has left the game.");
  }

  /**
   * A seated player who was marked away (their action timer ran out) is back: they get the
   * full action timer again. Does nothing for a player who is not away or has no seat.
   */
  private void imBack(ImBack gameCommand, T game, GameContext gameContext) {
    Player player = game.players().get(gameCommand.user().id());
    if (player == null) {
      throw new ValidationException("You have not joined this game.");
    }
    if (player.status() != PlayerStatus.AWAY || player.tableId() == null) {
      return;
    }
    player.status(PlayerStatus.ACTIVE);
    player.awayTimeouts(0);
    gameContext.queueEvent(new PlayerAwayChanged(Instant.now(), 0L, game.id(), player.userId(), false));
    gameContext.forceUpdate(true);
  }

  /**
   * A seated player who is out of chips steps away from the table instead of rebuying. The
   * seat is freed at once, so a table holding the next deal for them stops waiting. Unlike
   * {@link LeaveGame} the player stays in the game, and buying in later seats them again.
   */
  private void giveUpSeat(GiveUpSeat gameCommand, T game, GameContext gameContext) {
    Player player = game.players().get(gameCommand.user().id());
    if (player == null) {
      throw new ValidationException("You have not joined this game.");
    }
    Table table = player.tableId() == null ? null : game.tables().get(player.tableId());
    if (table == null) {
      throw new ValidationException("You do not have a seat to give up.");
    }
    for (int position = 1; position <= table.numberOfSeats(); position++) {
      Seat seat = table.seatAt(position);
      if (seat.player() == null || !seat.player().userId().equals(player.userId())) {
        continue;
      }
      if (seat.status() == Seat.Status.ACTIVE || seat.status() == Seat.Status.FOLDED) {
        throw new ValidationException("You can give up your seat once the hand is over.");
      }
      if (player.chipCount() > 0) {
        throw new ValidationException("You still have chips. Leave the game to give up your seat.");
      }
      seat.status(Seat.Status.EMPTY);
      seat.player(null);
      player.tableId(null);
      gameContext.queueEvent(new PlayerUnseated(
          Instant.now(), 0L, game.id(), player.userId(), table.id(), position));
      gameContext.forceUpdate(true);
      return;
    }
    throw new ValidationException("You do not have a seat to give up.");
  }

  /**
   * Remove a player from the game, vacating their seat if possible. If a hand is in progress
   * at their table and they are part of it (seat status {@code ACTIVE} or {@code FOLDED}),
   * the seat is retained and the player is marked {@code OUT}: the table folds their hand as
   * soon as the action reaches them (at once, if it is on them now) and frees the seat when
   * the hand is complete, emitting {@link PlayerLeft} then. Otherwise the seat is vacated
   * immediately and {@link PlayerLeft} is emitted now. In all cases the player's status is
   * set to {@code OUT} and a {@link GameMessage} is emitted; {@code disconnectedAt} is
   * cleared so a re-joined player gets a fresh grace window. Used by the explicit
   * {@code LeaveGame} command and by the disconnect-grace-period sweep.
   *
   * @param midHandMessage   message text emitted when the player is in a hand in progress
   *                         (e.g., "Alice will leave after the current hand.")
   * @param departureMessage message text emitted on immediate vacate or when the player
   *                         was not seated (e.g., "Alice has left the game.")
   */
  private void removePlayerFromGame(Player player, T game, GameContext gameContext,
                                    String midHandMessage, String departureMessage) {
    String vacatedTableId = null;
    Integer vacatedSeatPosition = null;
    if (player.tableId() != null) {
      Table table = game.tables().get(player.tableId());
      if (table != null) {
        boolean handInProgress = table.handPhase() != HandPhase.WAITING_FOR_PLAYERS
            && table.handPhase() != HandPhase.PREDEAL;
        for (int position = 1; position <= table.numberOfSeats(); position++) {
          Seat seat = table.seatAt(position);
          if (seat.player() != null && seat.player().userId().equals(player.userId())) {
            if (handInProgress && (seat.status() == Seat.Status.ACTIVE || seat.status() == Seat.Status.FOLDED)) {
              // Player is in the hand being played (live or folded): the table removes them after the hand
              player.status(PlayerStatus.OUT);
              player.disconnectedAt(null);
              gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), midHandMessage));
              gameContext.forceUpdate(true);
              return;
            }
            // Not in a hand, remove from seat immediately
            seat.status(Seat.Status.EMPTY);
            seat.player(null);
            vacatedTableId = table.id();
            vacatedSeatPosition = position;
            break;
          }
        }
      }
      player.tableId(null);
    }

    player.status(PlayerStatus.OUT);
    player.disconnectedAt(null);
    gameContext.queueEvent(new PlayerLeft(
        Instant.now(), 0L, game.id(), player.userId(), vacatedTableId, vacatedSeatPosition));
    gameContext.queueEvent(new GameMessage(Instant.now(), 0L, game.id(), departureMessage));
    gameContext.forceUpdate(true);
  }

  /**
   * Walk every player and evict any whose {@code disconnectedAt} is older than
   * {@code disconnectGraceSeconds}. Gated to {@link GameStatus#ACTIVE} and
   * {@link GameStatus#BALANCING}: while the game is {@code SCHEDULED}, {@code SEATING},
   * {@code PAUSED}, or {@code COMPLETED}, the timer does not advance and stamps survive
   * in case play resumes (or, for {@code COMPLETED}, are simply ignored). Eviction
   * delegates to {@link #removePlayerFromGame} so the mid-hand-vs-immediate vacate
   * behavior matches an explicit {@code LeaveGame}.
   */
  private void sweepDisconnectedPlayers(T game, GameContext gameContext) {
    GameStatus status = game.status();
    if (status != GameStatus.ACTIVE && status != GameStatus.BALANCING) {
      return;
    }
    Instant cutoff = Instant.now().minusSeconds(gameSettings.disconnectGraceSeconds());
    // Snapshot the players collection to avoid surprises if removePlayerFromGame is
    // ever extended to mutate game.players() (today it does not).
    for (Player player : new ArrayList<>(game.players().values())) {
      if (player.status() == PlayerStatus.OUT) {
        continue;
      }
      Instant disconnectedAt = player.disconnectedAt();
      if (disconnectedAt == null || !disconnectedAt.isBefore(cutoff)) {
        continue;
      }
      String alias = player.user().alias();
      removePlayerFromGame(player, game, gameContext,
          alias + " disconnected; will be removed after the current hand.",
          alias + " was removed after the disconnect grace period expired.");
    }
  }

  /**
   * Reset every non-null {@code Player.disconnectedAt} to {@code Instant.now()}. Called when
   * the game enters the sweep-eligible {@code ACTIVE} state from a state where the sweep
   * was gated off ({@code SEATING}, {@code PAUSED}). Without this, stamps that accumulated
   * during the non-sweep window would fire {@link #sweepDisconnectedPlayers} on the very
   * next tick, denying the disconnected player any effective grace.
   */
  private void refreshDisconnectGraceTimestamps(T game) {
    Instant now = Instant.now();
    for (Player player : game.players().values()) {
      if (player.disconnectedAt() != null) {
        player.disconnectedAt(now);
      }
    }
  }

  /**
   * Answer the requesting user, and only them, with the profile picture file ID of each
   * player in this game who has a picture.
   */
  private void getProfilePictures(GetProfilePictures gameCommand, T game, GameContext gameContext) {
    Map<String, String> pictureFileIds = new HashMap<>(profilePictureLookup.get());
    pictureFileIds.keySet().retainAll(game.players().keySet());
    gameContext.queueEvent(new ProfilePictures(
        Instant.now(),
        gameCommand.user().id(),
        game.id(),
        Map.copyOf(pictureFileIds)));
  }

  /**
   * Broadcast what a player typed to everyone in the game. Only players who have joined
   * can chat. Allowed in every game status, so players can talk before the first hand
   * and while the game is paused.
   */
  private void sendChatMessage(SendChatMessage gameCommand, T game, GameContext gameContext) {
    if (!game.players().containsKey(gameCommand.user().id())) {
      throw new ValidationException("You have not joined this game.");
    }
    String message = gameCommand.message() == null ? "" : gameCommand.message().strip();
    if (message.isEmpty()) {
      throw new ValidationException("A chat message cannot be empty.");
    }
    if (message.length() > SendChatMessage.MAX_MESSAGE_LENGTH) {
      throw new ValidationException(
          "A chat message cannot be longer than " + SendChatMessage.MAX_MESSAGE_LENGTH + " characters.");
    }
    gameContext.queueEvent(new ChatMessage(
        Instant.now(), 0, game.id(), gameCommand.user().id(), message));
  }

  private void getGameState(GetGameState gameCommand, T game, GameContext gameContext) {
    Map<String, Long> tableSeqs = new HashMap<>();
    for (Map.Entry<String, TableManager<T>> entry : tableManagers.entrySet()) {
      tableSeqs.put(entry.getKey(), entry.getValue().currentStreamSeq());
    }
    // Only an admin is sent the players' contact details.
    Map<String, PlayerContact> contacts = null;
    if (SecurityUtilities.userIsAdmin(gameCommand.user())) {
      contacts = new HashMap<>();
      for (Player player : game.players().values()) {
        contacts.put(player.userId(), new PlayerContact(player.user().email(), player.user().phone()));
      }
    }
    gameContext.queueEvent(new GameSnapshot(
        Instant.now(),
        gameCommand.user().id(),
        game.id(),
        game.name(),
        game.status(),
        game.startTime(),
        game.smallBlind(),
        game.bigBlind(),
        List.copyOf(game.players().values()),
        List.copyOf(game.tables().keySet()),
        gameStreamSeq.get(),
        Map.copyOf(tableSeqs),
        contacts
    ));
  }

  protected void applyGameSpecificCommand(GameCommand command, T game, GameContext gameContext) {
    throw new ValidationException("Unknown command: " + command.commandId());
  }

  // --- Helper methods ---

  /**
   * Count the number of players who are seated at tables (non-EMPTY seats).
   */
  private int countOfSeatedPlayers(T game) {
    int count = 0;
    for (Table table : game.tables().values()) {
      count += table.numberOfPlayers();
    }
    return count;
  }

  /**
   * Check if all tables in the game have PAUSED status.
   */
  private boolean allTablesPaused(T game) {
    if (game.tables().isEmpty()) {
      return true;
    }
    for (Table table : game.tables().values()) {
      if (table.status() != Table.Status.PAUSED) {
        return false;
      }
    }
    return true;
  }

  /**
   * Get the maximum buy-in for the game. For cash games this is on the CashGame model.
   */
  private int getMaxBuyIn(T game) {
    if (game instanceof CashGame cashGame) {
      return cashGame.maxBuyIn();
    }
    return Integer.MAX_VALUE;
  }

  /**
   * Move any lone player (a table with exactly one seated player and no hand in progress)
   * to another table that has an empty seat. The lone player can't play alone, so don't
   * make them wait for other tables to finish hands — slot them in as JOINED_WAITING and
   * let the next PREDEAL pick them up. The vacated source table becomes empty and will be
   * cleaned up by the existing empty-table sweep in tablesNeedBalancing().
   */
  private void relocateLonePlayers(T game, GameContext gameContext) {
    if (game.tables().size() < 2) {
      return;
    }
    for (Table source : new ArrayList<>(game.tables().values())) {
      if (source.numberOfPlayers() != 1 || source.handPhase() != HandPhase.WAITING_FOR_PLAYERS) {
        continue;
      }
      Table destination = null;
      for (Table candidate : game.tables().values()) {
        if (candidate == source) continue;
        if (candidate.seats().stream().anyMatch(s -> s.status() == Seat.Status.EMPTY)) {
          destination = candidate;
          break;
        }
      }
      if (destination == null) {
        continue;
      }
      Seat sourceSeat = source.seats().stream()
          .filter(s -> s.status() != Seat.Status.EMPTY && s.player() != null)
          .findFirst()
          .orElse(null);
      if (sourceSeat == null) {
        continue;
      }
      Player player = sourceSeat.player();
      String fromTableId = source.id();
      sourceSeat.status(Seat.Status.EMPTY);
      sourceSeat.player(null);
      TableUtils.assignPlayerToRandomSeat(player, destination);
      gameContext.queueEvent(new PlayerMovedTables(
          Instant.now(), 0L, game.id(), player.userId(), fromTableId, destination.id()));
    }
  }

  /**
   * Check if tables need rebalancing. Returns true if there is an imbalance of 2+ players
   * between the largest and smallest tables, or if there are more tables than needed.
   */
  private boolean tablesNeedBalancing(T game) {
    // Remove empty tables first (from both game.tables() and tableManagers), but always keep at least one table
    List<String> emptyTableIds = new ArrayList<>();
    for (Map.Entry<String, Table> entry : game.tables().entrySet()) {
      if (entry.getValue().numberOfPlayers() == 0) {
        emptyTableIds.add(entry.getKey());
      }
    }
    // Always keep at least one table — skip the first empty table if removing all would leave zero
    if (emptyTableIds.size() == game.tables().size() && !emptyTableIds.isEmpty()) {
      emptyTableIds.removeFirst();
    }
    for (String id : emptyTableIds) {
      game.tables().remove(id);
      tableManagers.remove(id);
    }

    if (game.tables().size() < 2) {
      return false;
    }

    int maxPlayers = Integer.MIN_VALUE;
    int minPlayers = Integer.MAX_VALUE;
    int totalPlayers = 0;

    for (Table table : game.tables().values()) {
      int count = table.numberOfPlayers();
      maxPlayers = Math.max(maxPlayers, count);
      minPlayers = Math.min(minPlayers, count);
      totalPlayers += count;
    }

    // Check for player count imbalance
    if (maxPlayers - minPlayers >= 2) {
      return true;
    }

    // Check for excess tables (more tables than needed)
    int minTables = (int) Math.ceil((double) totalPlayers / gameSettings.numberOfSeats());
    return game.tables().size() > Math.max(minTables, 1);
  }

  /**
   * Redistribute all seated players evenly across the optimal number of tables.
   * Called during the BALANCING state when all tables are paused.
   */
  private void redistributePlayers(T game, GameContext gameContext) {
    // Gather all seated players and remember their previous table assignments
    Map<String, String> previousTableIds = new HashMap<>();
    List<Player> seatedPlayers = new ArrayList<>();
    for (Table table : game.tables().values()) {
      for (Seat seat : table.seats()) {
        if (seat.player() != null && seat.status() != Seat.Status.EMPTY) {
          seatedPlayers.add(seat.player());
          previousTableIds.put(seat.player().userId(), table.id());
          seat.status(Seat.Status.EMPTY);
          seat.player(null);
        }
      }
    }

    if (seatedPlayers.isEmpty()) {
      return;
    }

    // Determine optimal number of tables
    int optimalTableCount = (int) Math.ceil((double) seatedPlayers.size() / gameSettings.numberOfSeats());
    optimalTableCount = Math.max(optimalTableCount, 1);

    // Remove excess tables or create new ones as needed
    while (game.tables().size() > optimalTableCount) {
      String lastKey = game.tables().lastKey();
      game.tables().remove(lastKey);
      tableManagers.remove(lastKey);
    }
    while (game.tables().size() < optimalTableCount) {
      String newTableId = "TABLE-" + game.tables().size();
      TableManager<T> tm = createTableManager(newTableId);
      tableManagers.put(newTableId, tm);
      game.tables().put(newTableId, tm.table());
    }

    // Distribute players round-robin across tables
    String[] tableIds = game.tables().keySet().toArray(new String[0]);
    int tableIndex = 0;
    for (Player player : seatedPlayers) {
      Table table = game.tables().get(tableIds[tableIndex]);
      TableUtils.assignPlayerToRandomSeat(player, table);
      String fromTableId = previousTableIds.get(player.userId());
      if (!table.id().equals(fromTableId)) {
        gameContext.queueEvent(new PlayerMovedTables(Instant.now(), 0L, game.id(), player.userId(), fromTableId, table.id()));
      }
      tableIndex = (tableIndex + 1) % tableIds.length;
    }
  }

  /**
   * Check if a new table is needed (all tables are full and players are waiting).
   */
  private void checkForNewTable(T game) {
    boolean allFull = true;
    for (Table table : game.tables().values()) {
      if (table.numberOfPlayers() < gameSettings.numberOfSeats()) {
        allFull = false;
        break;
      }
    }

    if (allFull) {
      // Check if there are unassigned players with chips (players without chips must buy in first)
      boolean hasUnassigned = false;
      for (Player player : game.players().values()) {
        if (player.tableId() == null && player.status() != PlayerStatus.OUT && player.chipCount() > 0) {
          hasUnassigned = true;
          break;
        }
      }

      if (hasUnassigned) {
        String newTableId = "TABLE-" + game.tables().size();
        TableManager<T> tm = createTableManager(newTableId);
        if (game.status() == GameStatus.ACTIVE) {
          tm.table().status(Table.Status.PLAYING);
        }
        tableManagers.put(newTableId, tm);
        game.tables().put(newTableId, tm.table());
      }
    }
  }
}
