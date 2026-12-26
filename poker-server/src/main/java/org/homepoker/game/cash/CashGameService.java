package org.homepoker.game.cash;

import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.homepoker.lib.exception.ResourceNotFound;
import org.homepoker.lib.exception.SecurityException;
import org.homepoker.lib.exception.ValidationException;
import org.homepoker.game.*;
import org.homepoker.lib.util.DateTimeUtils;
import org.homepoker.model.game.*;
import org.homepoker.model.game.cash.CashGame;
import org.homepoker.model.game.cash.CashGameDetails;
import org.homepoker.model.user.User;
import org.homepoker.recording.EventRecorderService;
import org.homepoker.security.SecurityUtilities;
import org.homepoker.threading.VirtualThreadManager;
import org.homepoker.user.UserManager;
import org.homepoker.user.UserPictureService;
import org.jspecify.annotations.Nullable;
import org.springframework.data.mongodb.core.MongoOperations;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.stereotype.Service;
import org.springframework.util.Assert;

import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Stream;

import static org.springframework.data.mongodb.core.query.Query.query;

@Service
@Slf4j
public class CashGameService {

  /** How many games that have not completed a user may own. Admins have no limit. */
  static final int MAX_OPEN_GAMES_PER_USER = 10;

  /** How long shutdown waits, over all games, for running ticks. Docker kills a container 10 seconds after asking it to stop. */
  private static final Duration SHUTDOWN_TIMEOUT = Duration.ofSeconds(5);

  private final CashGameRepository gameRepository;
  private final UserManager userManager;
  private final SecurityUtilities securityUtilities;
  private final MongoOperations mongoOperations;
  private final VirtualThreadManager threadManager;
  private final EventRecorderService eventRecorderService;
  private final UserPictureService userPictureService;

  @Nullable
  private final ScheduledFuture<?> gamesScheduler;

  /**
   * This is an atomic boolean that is used to ensure that only one thread is processing the game loop at a time.
   */
  private final AtomicBoolean processLock = new AtomicBoolean(false);

  private final Map<String, CashGameManager> gameManagerMap = new ConcurrentHashMap<>();

  private Instant lastGameCheck = Instant.now().minusSeconds(1);

  public CashGameService(CashGameRepository gameRepository, UserManager userManager, SecurityUtilities securityUtilities,
                         MongoOperations mongoOperations, VirtualThreadManager threadManager, GameServerProperties gameServerProperties,
                         EventRecorderService eventRecorderService, UserPictureService userPictureService) {
    this.gameRepository = gameRepository;
    this.userManager = userManager;
    this.mongoOperations = mongoOperations;
    this.securityUtilities = securityUtilities;
    this.threadManager = threadManager;
    this.eventRecorderService = eventRecorderService;
    this.userPictureService = userPictureService;

    // Set up a scheduled task to run a game "tick" based on the game loop interval.
    if (gameServerProperties.gameLoopIntervalMilliseconds() == 0) {
      log.info("Game loop is disabled for testing.");
      gamesScheduler = null;
    } else {
      ZonedDateTime now = ZonedDateTime.now();
      long initialDelay = Duration.between(now, now.plusSeconds(2).withNano(0)).toMillis();
      gamesScheduler = threadManager.getScheduler().scheduleAtFixedRate(
          this::processGames, initialDelay, 1000, TimeUnit.MILLISECONDS);
    }
  }

  /**
   * Currently we have a top-level scheduler that runs every second. This method will farm out additional threads
   * to process each game to check if new games should be loaded/started.
   */
  void processGames() {

    if (!processLock.compareAndSet(false, true)) {
      // Any additional virtual threads should simply return if there is already a processing thread in progress.
      log.warn("Game processing thread is already running, is it taking too long to process games?");
      return;
    }

    try {

      if (Instant.now().isAfter(lastGameCheck)) {
        // Spin up a new thread to load any new games that are not yet in memory (we do this once a minute)
        threadManager.getExecutor().submit(this::loadNewGames);
      }

      for (GameManager<CashGame> gameManager : List.copyOf(gameManagerMap.values())) {
        if (gameManager.gameStatus() == GameStatus.COMPLETED) {
          // Remove the game manager from the map if the game is completed.
          gameManagerMap.remove(gameManager.gameId());
        }
        // Spin up a new thread to process each game
        threadManager.getExecutor().submit(gameManager::processGameTick);
      }
    } catch (Exception e) {
      log.error("Error processing games", e);
    } finally {
      // Release the lock
      processLock.set(false);
    }
  }

  protected void loadNewGames() {
    try {
      lastGameCheck = DateTimeUtils.computeNextWallMinute();

      Instant startOfDay = DateTimeUtils.getStartOfDayInCurrentZone();
      Instant endOfDay = startOfDay.plus(Duration.ofDays(1));

      GameCriteria criteria = GameCriteria.builder()
          .statuses(List.of(GameStatus.SCHEDULED, GameStatus.ACTIVE, GameStatus.PAUSED))
          .startTime(startOfDay)
          .endTime(endOfDay)
          .build();
      List<CashGameDetails> games = findGames(criteria);
      for (CashGameDetails game : games) {
        getGameManger(game.id());
      }
    } catch (Exception e) {
      log.error("Error loading new games", e);
    }
  }

  /**
   * Saves every game in memory. An active game is otherwise saved only every few seconds, and a
   * restart would take back whatever was played since.
   * <p>
   * Each game is stopped before it is saved, so although sockets may still be open for a moment,
   * no player can see anything later than what is saved.
   * Spring destroys this bean before the repository and the event recorder it depends on.
   */
  @PreDestroy
  public void shutdown() {
    if (gamesScheduler != null) {
      // Not interrupted: it may be running a tick that is saving a game.
      gamesScheduler.cancel(false);
    }

    long deadline = System.nanoTime() + SHUTDOWN_TIMEOUT.toNanos();
    int saved = 0;
    for (CashGameManager manager : gameManagerMap.values()) {
      try {
        if (manager.stopAndSave(Duration.ofNanos(deadline - System.nanoTime()))) {
          saved++;
        } else {
          log.error("Game [{}] was still busy at shutdown and was not saved.", manager.gameId());
        }
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        log.error("Interrupted while saving games at shutdown.");
        break;
      } catch (RuntimeException e) {
        log.error("Could not save game [{}] at shutdown.", manager.gameId(), e);
      }
    }
    log.info("Saved {} of {} games at shutdown.", saved, gameManagerMap.size());
  }

  /**
   * Find cash games that have been persisted.
   *
   * @param criteria The search criteria
   * @return A list of games that match the criteria.
   */
  public List<CashGameDetails> findGames(GameCriteria criteria) {

    if (criteria.statuses() == null && criteria.startTime() == null && criteria.endTime() == null) {
      //No criteria provided, return all games.
      return gameRepository.findAll().stream().map(CashGameService::gameToGameDetails).toList();
    }

    Criteria mongoCriteria = new Criteria();

    if (criteria.statuses() != null) {
      mongoCriteria.and("status").in(criteria.statuses());
    }
    if (criteria.startTime() != null && criteria.endTime() != null) {
      mongoCriteria.and("startTime").gte(criteria.startTime()).lte(criteria.endTime());
    } else if (criteria.startTime() != null) {
      mongoCriteria.and("startTime").gte(criteria.startTime());
    } else if (criteria.endTime() != null) {
      mongoCriteria.and("startTime").lte(criteria.endTime());
    }
    return mongoOperations.query(CashGame.class)
        .matching(query(mongoCriteria))
        .all().stream()
        .map(CashGameService::gameToGameDetails).toList();
  }

  /**
   * Get the game manager for a given gameId.
   *
   * @param gameId The game Id
   * @return A game manager for the game or an error if the game does not exist.
   */
  public CashGameManager getGameManger(String gameId) {

    return gameManagerMap.computeIfAbsent(gameId,
        (_) -> {
          //If the game manager is not yet in memory, we retrieve the game from
          //the database and materialize the game manager
          CashGame game = gameRepository.findById(gameId).orElseThrow(
              () -> new ResourceNotFound("The cash game [" + gameId + "] does not exist.")
          );
          CashGameManager manager = new CashGameManager(game, this,  userManager, securityUtilities, eventRecorderService);
          manager.setProfilePictureLookup(userPictureService::getPictureFileIds);
          return manager;
        });
  }

  /** Test-only: drop the cached CashGameManager so the next getGameManger() reconstructs it. */
  public void invalidateGameManagerForTest(String gameId) {
    getGameManagerMap().remove(gameId);
  }

  /**
   * Create/schedule a new game.
   * <p>
   * The game state passed into this method will be validated.
   *
   * @param gameDetails The passed in game state is used to persist a new game.
   * @return The fully persisted game state. If the game's start date is past the current time-stamp, it will be marked as "PAUSED"
   * @throws ValidationException If a validation error occurs
   */
  public CashGameDetails createGame(CashGameDetails gameDetails) {
    User owner = gameDetails.owner();
    if (!SecurityUtilities.userIsAdmin(owner)
        && gameRepository.countByOwner_IdAndStatusNot(owner.id(), GameStatus.COMPLETED) >= MAX_OPEN_GAMES_PER_USER) {
      throw new ValidationException("You cannot have more than " + MAX_OPEN_GAMES_PER_USER + " open games.");
    }
    return CashGameService.gameToGameDetails(
        gameRepository.save(applyDetailsToGame(CashGame.builder().build(), gameDetails))
    );
  }

  /**
   * Update an existing game. Only the game's owner or an admin may do this, and the game
   * keeps its owner: any owner in {@code details} is ignored.
   *
   * @param details The game details to be applied to the game.
   * @param requester The user asking for the update.
   * @return The updated game state.
   * @throws SecurityException If the requester is neither the owner nor an admin
   * @throws ValidationException If the game does not exist or a validation error occurs
   */
  public CashGameDetails updateGameDetails(final CashGameDetails details, User requester) {

    CashGame game = gameRepository.findById(details.id()).orElseThrow(
        () -> new ResourceNotFound("The cash game [" + details.id() + "] does not exist.")
    );

    requireOwnerOrAdmin(game, requester);

    return CashGameService.gameToGameDetails(
        gameRepository.save(applyDetailsToGame(game, details.withOwner(game.owner()))));
  }

  /**
   * Retrieve the game details for an existing game.
   *
   * @param gameId The Id of the game.
   * @return The game details or an error if the game does not exist.
   * @throws ValidationException If the game does not exist or a validation error occurs
   */
  public CashGameDetails getGameDetails(String gameId) {
    return gameToGameDetails(
        gameRepository.findById(gameId).orElseThrow(
            () -> new ResourceNotFound("The cash game [" + gameId + "] does not exist.")
        )
    );
  }

  /**
   * Delete an existing game. Only the game's owner or an admin may do this.
   *
   * @param gameId The ID of the game
   * @param requester The user asking for the deletion.
   * @throws ResourceNotFound If the game does not exist
   * @throws SecurityException If the requester is neither the owner nor an admin
   */
  public void deleteGame(String gameId, User requester) {
    CashGame game = gameRepository.findById(gameId).orElseThrow(
        () -> new ResourceNotFound("The cash game [" + gameId + "] does not exist.")
    );
    requireOwnerOrAdmin(game, requester);
    gameRepository.deleteById(gameId);
  }

  /**
   * The names of the games a user owns or is a player in, even one who left, that have not completed.
   */
  public List<String> findUnfinishedGameNames(String userId) {
    Map<String, CashGame> games = new HashMap<>();
    gameRepository.findAll().forEach(game -> games.put(game.id(), game));
    // A game in memory is ahead of the stored one.
    gameManagerMap.forEach((gameId, manager) -> games.put(gameId, manager.currentGame()));
    return games.values().stream()
        .filter(game -> game.status() != GameStatus.COMPLETED && involves(game, userId))
        .map(CashGame::name)
        .sorted()
        .toList();
  }

  /**
   * Clears a user's email and phone from their completed games, which each hold a copy of the user.
   */
  public void removeContactDetails(String userId) {
    // First those in memory, which may be saved once more.
    for (CashGameManager manager : gameManagerMap.values()) {
      removeContactDetails(manager.currentGame(), userId);
    }
    for (CashGame game : gameRepository.findAll()) {
      if (removeContactDetails(game, userId)) {
        gameRepository.save(game);
      }
    }
  }

  private static boolean removeContactDetails(CashGame game, String userId) {
    if (game.status() != GameStatus.COMPLETED || !involves(game, userId)) {
      return false;
    }
    if (game.owner().id().equals(userId)) {
      game.owner(withoutContactDetails(game.owner()));
    }
    Stream<Player> seated = game.tables().values().stream()
        .filter(table -> table.seats() != null)
        .flatMap(table -> table.seats().stream())
        .map(Seat::player);
    // A stored seat has its own copy of the player.
    Stream.concat(game.players().values().stream(), seated)
        .filter(player -> player != null && player.userId().equals(userId))
        .forEach(player -> player.user(withoutContactDetails(player.user())));
    return true;
  }

  private static User withoutContactDetails(User user) {
    return user.withEmail("").withPhone("");
  }

  private static boolean involves(CashGame game, String userId) {
    return game.owner().id().equals(userId) || game.players().containsKey(userId);
  }

  private static void requireOwnerOrAdmin(CashGame game, User requester) {
    if (!SecurityUtilities.userIsAdmin(requester) && !requester.id().equals(game.owner().id())) {
      throw new SecurityException("Access Denied");
    }
  }

  /**
   * This method will apply the game details to the game and return the cash game.
   *
   * @param game        The game that will have the details applied to it.
   * @param gameDetails The game details.
   * @return A mono of the CashGame
   */
  private CashGame applyDetailsToGame(CashGame game, CashGameDetails gameDetails) {

    if (game.status() != GameStatus.SCHEDULED) {
      throw new ValidationException("You can only update the details of the game prior to it starting");
    }
    Assert.notNull(gameDetails.type(), "The game type is required when creating a game.");
    Assert.hasText(gameDetails.name(), "The name is required when creating a game.");
    Assert.notNull(gameDetails.maxBuyIn(), "The max buy-in amount is required when creating a game.");
    Assert.notNull(gameDetails.owner(), "The game owner is required when creating a game.");
    Assert.notNull(gameDetails.smallBlind(), "The small blind must be defined for a cash game.");

    //If the start date is not specified, we default to "now" so the game immediately transitions to SEATING
    // (where tables are created and players are seated). The admin can then start the game when ready.
    Instant now = Instant.now();
    Instant startTime = gameDetails.startTime();

    if (startTime == null) {
      startTime = now;
    }

    //Default game type to Texas Hold'em.
    GameType gameType = gameDetails.type();

    //If big blind is not explicitly passed in, we just double the small blind.
    int bigBlind = gameDetails.smallBlind() * 2;
    if (gameDetails.bigBlind() != null) {
      bigBlind = gameDetails.bigBlind();
      if (bigBlind <= gameDetails.smallBlind()) {
        throw new ValidationException("The big blind must be larger then the small blind. Typically it should be double the small blind.");
      }
    }

    game = game
        .name(gameDetails.name())
        .type(gameType)
        .status(GameStatus.SCHEDULED)
        .startTime(startTime)
        .maxBuyIn(gameDetails.maxBuyIn())
        .smallBlind(gameDetails.smallBlind())
        .bigBlind(bigBlind)
        .owner(gameDetails.owner());

    if (!game.players().containsKey(game.owner().id())) {
      game.addPlayer(Player.builder().user(game.owner()).status(PlayerStatus.AWAY).build());
    }
    return game;
  }

  /**
   * Method to convert a cash game into a cash game details.
   *
   * @param game The cash game
   * @return The details for the cash game.
   */
  private static CashGameDetails gameToGameDetails(CashGame game) {
    return CashGameDetails.builder()
        .id(game.id())
        .name(game.name())
        .type(game.type())
        .status(game.status())
        .startTime(game.startTime())
        .maxBuyIn(game.maxBuyIn())
        .owner(game.owner())
        .smallBlind(game.smallBlind())
        .bigBlind(game.bigBlind())
        .players(List.copyOf(game.players().values()))
        .build();
  }

  public CashGame saveGame(CashGame game) {
    return gameRepository.save(game);
  }

  /**
   * Used for testing purposes only.
   *
   * @param lastGameCheck The last game check time can be set in the past to test the game loop (and ensure it loads new games).
   */
  protected void setLastGameCheck(Instant lastGameCheck) {
    this.lastGameCheck = lastGameCheck;
  }

  /**
   * Used for testing purposes only.
   *
   * @return A copy of the game managerMap.
   */
  protected Map<String, CashGameManager> getGameManagerMap() {
    return gameManagerMap;
  }
}
