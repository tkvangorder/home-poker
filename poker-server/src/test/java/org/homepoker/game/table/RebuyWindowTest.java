package org.homepoker.game.table;

import org.homepoker.model.command.BuyIn;
import org.homepoker.model.command.GiveUpSeat;
import org.homepoker.model.command.LeaveGame;
import org.homepoker.model.command.PauseGame;
import org.homepoker.model.command.PlayerActionCommand;
import org.homepoker.model.command.ResumeGame;
import org.homepoker.model.event.PokerEvent;
import org.homepoker.model.event.game.PlayerUnseated;
import org.homepoker.model.event.table.WaitingForPlayers;
import org.homepoker.model.event.user.UserMessage;
import org.homepoker.model.event.table.WaitingForRebuys;
import org.homepoker.model.game.HandPhase;
import org.homepoker.model.game.Player;
import org.homepoker.model.game.PlayerAction;
import org.homepoker.model.game.PlayerStatus;
import org.homepoker.model.game.Seat;
import org.homepoker.model.game.Table;
import org.homepoker.test.GameManagerTestFixture;
import org.homepoker.test.TestDataHelper;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * When a player loses their last chips, the table holds the next deal ({@code PREDEAL})
 * for {@code predealTimeSeconds} so they can rebuy. A player who rebuys is dealt back in;
 * one who does not gives up their seat.
 */
class RebuyWindowTest {

  @Test
  void bustedPlayerHoldsTheNextDealAndTheTableAnnouncesWhoItIsWaitingFor() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    Player busted = finishHandWithBustedPlayers(fixture, 1).getFirst();

    assertThat(table.handPhase()).isEqualTo(HandPhase.PREDEAL);
    assertThat(table.handNumber()).as("no new hand is dealt during the wait").isEqualTo(1);
    assertThat(busted.status()).isEqualTo(PlayerStatus.BUYING_IN);
    assertThat(busted.tableId()).as("the seat is held during the wait").isEqualTo(table.id());

    WaitingForRebuys event = lastEventOfType(fixture, WaitingForRebuys.class);
    assertThat(event.tableId()).isEqualTo(table.id());
    assertThat(event.userIds()).containsExactly(busted.userId());
    assertThat(event.deadline()).isEqualTo(table.rebuyDeadline());
    assertThat(table.rebuyDeadline()).isBetween(Instant.now().plusSeconds(25), Instant.now().plusSeconds(31));

    // Still inside the window: ticking changes nothing.
    fixture.tick();
    assertThat(table.handPhase()).isEqualTo(HandPhase.PREDEAL);
  }

  @Test
  void rebuyingEndsTheWaitAtOnceAndDealsThePlayerBackIn() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    Player busted = finishHandWithBustedPlayers(fixture, 1).getFirst();

    fixture.submitCommand(new BuyIn(fixture.gameId(), busted.user(), 5000));
    fixture.tick();

    assertThat(table.handPhase()).isEqualTo(HandPhase.PRE_FLOP_BETTING);
    assertThat(table.handNumber()).isEqualTo(2);
    assertThat(table.rebuyDeadline()).isNull();
    assertThat(seatOf(table, busted).status()).isEqualTo(Seat.Status.ACTIVE);
    assertThat(seatOf(table, busted).cards()).hasSize(2);
    assertThat(fixture.savedEvents()).noneMatch(e -> e instanceof PlayerUnseated);
  }

  @Test
  void tableKeepsWaitingUntilEveryBustedPlayerHasRebought() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    List<Player> busted = finishHandWithBustedPlayers(fixture, 2);

    assertThat(lastEventOfType(fixture, WaitingForRebuys.class).userIds())
        .containsExactlyInAnyOrder(busted.get(0).userId(), busted.get(1).userId());

    fixture.submitCommand(new BuyIn(fixture.gameId(), busted.get(0).user(), 5000));
    fixture.tick();
    assertThat(table.handPhase()).as("one player is still deciding").isEqualTo(HandPhase.PREDEAL);

    fixture.submitCommand(new BuyIn(fixture.gameId(), busted.get(1).user(), 5000));
    fixture.tick();
    assertThat(table.handPhase()).isEqualTo(HandPhase.PRE_FLOP_BETTING);
  }

  @Test
  void playerWhoDoesNotRebuyInTimeLosesTheirSeatAndPlayGoesOn() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    List<Player> busted = finishHandWithBustedPlayers(fixture, 2);
    Player rebuyer = busted.get(0);
    Player idler = busted.get(1);
    int idlerPosition = positionOf(table, idler);

    fixture.submitCommand(new BuyIn(fixture.gameId(), rebuyer.user(), 5000));
    fixture.tick();

    // The window runs out.
    table.rebuyDeadline(Instant.now().minusSeconds(1));
    fixture.tick();

    assertThat(table.seatAt(idlerPosition).status()).isEqualTo(Seat.Status.EMPTY);
    assertThat(table.seatAt(idlerPosition).player()).isNull();
    assertThat(idler.tableId()).isNull();
    assertThat(fixture.manager().getGame().players()).as("they are still in the game").containsKey(idler.userId());

    PlayerUnseated event = lastEventOfType(fixture, PlayerUnseated.class);
    assertThat(event.userId()).isEqualTo(idler.userId());
    assertThat(event.tableId()).isEqualTo(table.id());
    assertThat(event.seatPosition()).isEqualTo(idlerPosition);

    assertThat(table.handPhase()).isEqualTo(HandPhase.PRE_FLOP_BETTING);
    assertThat(table.handNumber()).isEqualTo(2);
    assertThat(seatOf(table, rebuyer).status()).isEqualTo(Seat.Status.ACTIVE);
    assertThat(table.rebuyDeadline()).isNull();
  }

  @Test
  void unseatedPlayerGetsASeatAgainByBuyingInLater() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    Player idler = finishHandWithBustedPlayers(fixture, 1).getFirst();
    table.rebuyDeadline(Instant.now().minusSeconds(1));
    fixture.tick();
    assertThat(idler.tableId()).isNull();

    fixture.submitCommand(new BuyIn(fixture.gameId(), idler.user(), 5000));
    fixture.tick();

    assertThat(idler.tableId()).isEqualTo(table.id());
    assertThat(seatOf(table, idler).status()).isEqualTo(Seat.Status.JOINED_WAITING);
  }

  @Test
  void headsUpTableWaitsForPlayersOnceTheLoserIsUnseated() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    finishHandWithBustedPlayers(fixture, 4);

    table.rebuyDeadline(Instant.now().minusSeconds(1));
    fixture.tick();

    assertThat(table.numberOfPlayers()).isEqualTo(1);
    assertThat(table.handPhase()).isEqualTo(HandPhase.WAITING_FOR_PLAYERS);
    assertThat(fixture.lastSavedEvent()).isInstanceOf(WaitingForPlayers.class);
  }

  @Test
  void pausingDuringTheWaitKeepsSeatsAndRestartsTheWindowOnResume() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    Player busted = finishHandWithBustedPlayers(fixture, 1).getFirst();

    // Even a deadline that has passed must not cost a seat once the game is being stopped.
    table.rebuyDeadline(Instant.now().minusSeconds(1));
    fixture.submitCommand(new PauseGame(fixture.gameId(), TestDataHelper.adminUser()));
    fixture.tick();
    fixture.tick();

    assertThat(table.status()).isEqualTo(Table.Status.PAUSED);
    assertThat(table.rebuyDeadline()).isNull();
    assertThat(busted.tableId()).isEqualTo(table.id());

    int announcements = countEvents(fixture, WaitingForRebuys.class);
    fixture.submitCommand(new ResumeGame(fixture.gameId(), TestDataHelper.adminUser()));
    fixture.tick();
    fixture.tick();

    assertThat(table.handPhase()).isEqualTo(HandPhase.PREDEAL);
    assertThat(table.rebuyDeadline()).isAfter(Instant.now().plusSeconds(25));
    assertThat(countEvents(fixture, WaitingForRebuys.class)).isEqualTo(announcements + 1);
    assertThat(busted.tableId()).isEqualTo(table.id());
  }

  @Test
  void givingUpTheSeatEndsTheWaitAtOnceAndKeepsThePlayerInTheGame() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    Player busted = finishHandWithBustedPlayers(fixture, 1).getFirst();
    int position = positionOf(table, busted);

    fixture.submitCommand(new GiveUpSeat(fixture.gameId(), busted.user()));
    fixture.tick();

    assertThat(table.seatAt(position).status()).isEqualTo(Seat.Status.EMPTY);
    assertThat(table.seatAt(position).player()).isNull();
    assertThat(busted.tableId()).isNull();
    assertThat(busted.status()).as("they have not left the game").isNotEqualTo(PlayerStatus.OUT);

    PlayerUnseated event = lastEventOfType(fixture, PlayerUnseated.class);
    assertThat(event.userId()).isEqualTo(busted.userId());
    assertThat(event.seatPosition()).isEqualTo(position);

    assertThat(table.handPhase()).as("the table deals without waiting out the clock")
        .isEqualTo(HandPhase.PRE_FLOP_BETTING);
    assertThat(table.handNumber()).isEqualTo(2);

    // Changing their mind later works like any other buy-in.
    fixture.submitCommand(new BuyIn(fixture.gameId(), busted.user(), 5000));
    fixture.tick();
    assertThat(busted.tableId()).isEqualTo(table.id());
    assertThat(busted.status()).isEqualTo(PlayerStatus.ACTIVE);
  }

  @Test
  void tableStillWaitsForOtherBustedPlayersAfterOneGivesUpTheirSeat() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    List<Player> busted = finishHandWithBustedPlayers(fixture, 2);

    fixture.submitCommand(new GiveUpSeat(fixture.gameId(), busted.get(0).user()));
    fixture.tick();

    assertThat(table.handPhase()).isEqualTo(HandPhase.PREDEAL);
    assertThat(busted.get(1).tableId()).isEqualTo(table.id());
  }

  @Test
  void playerInAHandCannotGiveUpTheirSeat() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    Player player = table.seatAt(table.actionPosition()).player();

    fixture.submitCommand(new GiveUpSeat(fixture.gameId(), player.user()));
    fixture.tick();

    assertThat(player.tableId()).isEqualTo(table.id());
    assertThat(fixture.savedEvents()).noneMatch(e -> e instanceof PlayerUnseated);
    assertThat(lastEventOfType(fixture, UserMessage.class).message()).contains("once the hand is over");
  }

  @Test
  void playerWithChipsCannotGiveUpTheirSeat() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    Player busted = finishHandWithBustedPlayers(fixture, 1).getFirst();
    // Put chips back in front of them without a buy-in, so they are still waiting in their seat.
    Player waiting = busted;
    waiting.chipCount(5000);
    assertThat(seatOf(table, waiting).status()).isEqualTo(Seat.Status.JOINED_WAITING);

    fixture.submitCommand(new GiveUpSeat(fixture.gameId(), waiting.user()));
    fixture.tick();

    assertThat(waiting.tableId()).isEqualTo(table.id());
    assertThat(fixture.savedEvents()).noneMatch(e -> e instanceof PlayerUnseated);
    assertThat(lastEventOfType(fixture, UserMessage.class).message()).contains("still have chips");
  }

  @Test
  void playerWithoutASeatCannotGiveOneUp() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Player busted = finishHandWithBustedPlayers(fixture, 1).getFirst();
    fixture.submitCommand(new GiveUpSeat(fixture.gameId(), busted.user()));
    fixture.tick();

    fixture.submitCommand(new GiveUpSeat(fixture.gameId(), busted.user()));
    fixture.tick();

    assertThat(countEvents(fixture, PlayerUnseated.class)).isEqualTo(1);
    assertThat(lastEventOfType(fixture, UserMessage.class).message()).contains("do not have a seat");
  }

  @Test
  void leavingTheGameDuringTheWaitAlsoEndsIt() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    Player busted = finishHandWithBustedPlayers(fixture, 1).getFirst();

    fixture.submitCommand(new LeaveGame(fixture.gameId(), busted.user()));
    fixture.tick();

    assertThat(busted.status()).isEqualTo(PlayerStatus.OUT);
    assertThat(busted.tableId()).isNull();
    assertThat(table.handPhase()).isEqualTo(HandPhase.PRE_FLOP_BETTING);
  }

  // --- helpers ---

  private static Table table(GameManagerTestFixture fixture) {
    return fixture.manager().getGame().tables().get(fixture.tableId());
  }

  /**
   * Folds the hand around to the big blind, empties the stacks of {@code count} of the
   * players who folded, and ends the review period, so the table has just finished a hand
   * in which those players went broke.
   */
  private static List<Player> finishHandWithBustedPlayers(GameManagerTestFixture fixture, int count) {
    Table table = table(fixture);
    int bigBlind = table.bigBlindPosition();
    while (table.handPhase() == HandPhase.PRE_FLOP_BETTING) {
      Seat seat = table.seatAt(table.actionPosition());
      fixture.submitCommand(new PlayerActionCommand(
          fixture.gameId(), fixture.tableId(), seat.player().user(), new PlayerAction.Fold()));
      fixture.tick();
    }
    assertThat(table.handPhase()).isEqualTo(HandPhase.HAND_COMPLETE);

    List<Player> busted = new java.util.ArrayList<>();
    for (int pos = 1; pos <= table.numberOfSeats() && busted.size() < count; pos++) {
      Player player = table.seatAt(pos).player();
      if (player != null && pos != bigBlind) {
        player.chipCount(0);
        busted.add(player);
      }
    }
    assertThat(busted).hasSize(count);

    table.phaseStartedAt(Instant.now().minusSeconds(60));
    fixture.tick();
    return busted;
  }

  private static int positionOf(Table table, Player player) {
    for (int pos = 1; pos <= table.numberOfSeats(); pos++) {
      if (table.seatAt(pos).player() == player) return pos;
    }
    throw new AssertionError(player.userId() + " is not seated");
  }

  private static Seat seatOf(Table table, Player player) {
    return table.seatAt(positionOf(table, player));
  }

  private static <E extends PokerEvent> E lastEventOfType(GameManagerTestFixture fixture, Class<E> type) {
    return fixture.savedEvents().reversed().stream()
        .filter(type::isInstance).map(type::cast).findFirst()
        .orElseThrow(() -> new AssertionError("No " + type.getSimpleName() + " was emitted"));
  }

  private static int countEvents(GameManagerTestFixture fixture, Class<? extends PokerEvent> type) {
    return (int) fixture.savedEvents().stream().filter(type::isInstance).count();
  }
}
