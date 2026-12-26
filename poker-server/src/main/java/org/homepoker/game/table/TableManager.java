package org.homepoker.game.table;

import org.homepoker.game.GameContext;
import org.homepoker.game.GameSettings;
import org.homepoker.model.command.GameCommand;
import org.homepoker.model.command.GetTableState;
import org.homepoker.model.command.SendEmote;
import org.homepoker.model.command.ThrowItem;
import org.homepoker.model.event.table.ItemThrown;
import org.homepoker.model.event.table.PlayerEmoted;
import org.homepoker.model.event.user.TableSnapshot;
import org.homepoker.lib.exception.ValidationException;
import org.homepoker.model.game.Game;
import org.homepoker.model.game.Seat;
import org.homepoker.model.game.Seat.SeatCard;
import org.homepoker.model.game.Table;

import org.jspecify.annotations.Nullable;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

public abstract class TableManager<T extends Game<T>> {

  private final GameSettings gameSettings;
  protected final Table table;

  /**
   * Per-table sequence counter for the table's broadcast event stream. Game-loop thread only.
   * Stamps every {@link org.homepoker.model.event.TableEvent} at fan-out so clients can detect gaps.
   */
  private final AtomicLong tableStreamSeq = new AtomicLong(0);

  /** When each player may next send an emote, and next throw each item. Not persisted. */
  private final Cooldowns cooldowns = new Cooldowns();

  public TableManager(GameSettings gameSettings, Table table) {
    this.gameSettings = gameSettings;
    this.table = table;
  }

  protected GameSettings gameSettings() {
    return gameSettings;
  }

  public Table table() {
    return table;
  }

  /**
   * Returns the seq that has already been assigned to the most recently published TableEvent
   * on this table's stream. {@code 0} means none assigned yet.
   */
  public long currentStreamSeq() {
    return tableStreamSeq.get();
  }

  /**
   * Advance and return the next sequence number for this table's stream.
   * Game-loop thread only.
   */
  public long nextStreamSeq() {
    return tableStreamSeq.incrementAndGet();
  }

  public final void applyCommand(GameCommand command, Game<T> game, GameContext gameContext) {

    switch (command) {
      case GetTableState c -> gameContext.queueEvent(new TableSnapshot(
          Instant.now(), c.user().id(), c.gameId(), sanitizeTable(table, c.user().id()),
          seatsWithCards(table), currentStreamSeq()));
      case SendEmote c -> sendEmote(c, game, gameContext, Instant.now());
      case ThrowItem c -> throwItem(c, game, gameContext, Instant.now());
      default ->
          // Allow the subclass to handle any commands that are specific to the game type.
          applySubcommand(command, game, gameContext);
    }
  }

  /**
   * Relay an emote to the table. Allowed in every table status and hand phase: emotes are
   * cosmetic and never touch the hand. Only a seated player can send one, and not more often
   * than every {@link SendEmote#COOLDOWN_SECONDS} seconds.
   */
  private void sendEmote(SendEmote command, Game<T> game, GameContext gameContext, Instant now) {
    String userId = command.user().id();
    int seatPosition = seatPositionOf(userId);
    if (seatPosition < 0) {
      throw new ValidationException("You are not seated at this table.");
    }
    if (command.emote() == null) {
      throw new ValidationException("Choose an emote to send.");
    }
    String key = "emote:" + userId;
    if (!cooldowns.remaining(key, now).isZero()) {
      throw new ValidationException("Wait a moment before sending another emote.");
    }
    cooldowns.start(key, now, Duration.ofSeconds(SendEmote.COOLDOWN_SECONDS));
    gameContext.queueEvent(new PlayerEmoted(
        now, 0L, game.id(), table.id(), seatPosition, userId, command.emote()));
  }

  /**
   * Relay a thrown item to the table. Allowed in every table status and hand phase. The
   * thrower and the target must both be seated here, and a player cannot throw the same item
   * again for {@link ThrowItem#COOLDOWN_SECONDS} seconds; other items stay available.
   */
  private void throwItem(ThrowItem command, Game<T> game, GameContext gameContext, Instant now) {
    String userId = command.user().id();
    int seatPosition = seatPositionOf(userId);
    if (seatPosition < 0) {
      throw new ValidationException("You are not seated at this table.");
    }
    if (command.item() == null) {
      throw new ValidationException("Choose something to throw.");
    }
    if (userId.equals(command.targetUserId())) {
      throw new ValidationException("You cannot throw something at yourself.");
    }
    int targetSeatPosition = command.targetUserId() == null ? -1 : seatPositionOf(command.targetUserId());
    if (targetSeatPosition < 0) {
      throw new ValidationException("That player is not seated at this table.");
    }
    String key = "throw:" + userId + ":" + command.item();
    Duration remaining = cooldowns.remaining(key, now);
    if (!remaining.isZero()) {
      long secondsLeft = Math.max(1, remaining.toSeconds());
      throw new ValidationException(
          "You can throw that again in " + secondsLeft + (secondsLeft == 1 ? " second." : " seconds."));
    }
    cooldowns.start(key, now, Duration.ofSeconds(ThrowItem.COOLDOWN_SECONDS));
    gameContext.queueEvent(new ItemThrown(
        now, 0L, game.id(), table.id(), seatPosition, userId, targetSeatPosition,
        command.targetUserId(), command.item(), ThrowItem.COOLDOWN_SECONDS));
  }

  /** The 1-indexed seat the player sits in at this table, or -1 when they are not seated here. */
  private int seatPositionOf(String userId) {
    int size = table.seats().size();
    for (int position = 1; position <= size; position++) {
      Seat seat = table.seatAt(position);
      if (seat.player() != null && userId.equals(seat.player().userId())) {
        return position;
      }
    }
    return -1;
  }

  /**
   * This method handles state transitions (at the table level), subclasses override this method to
   * handle transitions specific to the game type.
   *
   * @param gameContext The current game context
   */
  public abstract void transitionTable(Game<T> game, GameContext gameContext);

  /**
   * Give subclasses the opportunity to handle any commands that are specific to the game type.
   * @param command The command to apply
   * @param gameContext The current game context
   */
  protected void applySubcommand(GameCommand command, Game<T> game, GameContext gameContext) {
  }

  /**
   * The 1-indexed positions of the seats that hold hole cards, folded hands included. Who was
   * dealt in is public; what they were dealt is not, so this returns positions only.
   */
  static List<Integer> seatsWithCards(Table table) {
    List<Integer> positions = new ArrayList<>();
    for (int position = 1; position <= table.numberOfSeats(); position++) {
      Seat seat = table.seatAt(position);
      if (seat.player() != null && seat.cards() != null && !seat.cards().isEmpty()) {
        positions.add(position);
      }
    }
    return List.copyOf(positions);
  }

  /**
   * Creates a copy of the table as one user may see it. Their own seat keeps everything. Every
   * other seat loses its pending intent and every hole card that has not been turned face
   * up ({@link SeatCard#showCard()}): a hidden card is dropped from the list, never blanked,
   * and a seat with nothing face up has {@code cards == null}.
   * <p>
   * The table and every seat are always copied, never shared. Events are serialized at the end
   * of the tick, after the table has moved on: a shared seat would go out with whatever was
   * dealt to it in the meantime. Do not use the {@code with} methods here, since they return
   * the same object when the value does not change.
   */
  static Table sanitizeTable(Table table, String userId) {
    List<Seat> seats = new ArrayList<>();
    for (Seat seat : table.seats()) {
      boolean own = userId.equals(seat.userLoginId());
      seats.add(seat.toBuilder()
          .cards(own ? copyOf(seat.cards()) : faceUpCards(seat.cards()))
          .pendingIntent(own ? seat.pendingIntent() : null)
          .build());
    }
    return table.toBuilder()
        .seats(seats)
        .communityCards(new ArrayList<>(table.communityCards()))
        .pots(new ArrayList<>(table.pots()))
        .build();
  }

  @Nullable
  private static List<SeatCard> copyOf(@Nullable List<SeatCard> cards) {
    return cards == null ? null : new ArrayList<>(cards);
  }

  @Nullable
  private static List<SeatCard> faceUpCards(@Nullable List<SeatCard> cards) {
    if (cards == null) {
      return null;
    }
    List<SeatCard> faceUp = cards.stream().filter(SeatCard::showCard).toList();
    return faceUp.isEmpty() ? null : faceUp;
  }
}
