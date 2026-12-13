package org.homepoker.game.table;

import org.homepoker.model.command.ImBack;
import org.homepoker.model.command.LeaveGame;
import org.homepoker.model.command.PlayerActionCommand;
import org.homepoker.model.event.game.PlayerAwayChanged;
import org.homepoker.model.event.game.PlayerLeft;
import org.homepoker.model.event.table.ActionOnPlayer;
import org.homepoker.model.event.table.PlayerActed;
import org.homepoker.model.event.table.PlayerTimedOut;
import org.homepoker.model.game.HandPhase;
import org.homepoker.model.game.Player;
import org.homepoker.model.game.PlayerAction;
import org.homepoker.model.game.PlayerStatus;
import org.homepoker.model.game.Seat;
import org.homepoker.model.game.Table;
import org.homepoker.test.GameManagerTestFixture;
import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Players the table should not wait for: one whose action timer ran out is marked away and
 * gets a short timer, one who keeps timing out while away is folded with no timer, and one
 * who left the game is folded as soon as the action reaches them and loses the seat when the
 * hand is complete.
 */
class AwayAndLeavingPlayersTest {

  private static Table table(GameManagerTestFixture fixture) {
    return fixture.manager().getGame().tables().get(fixture.tableId());
  }

  private static Player playerOnAction(GameManagerTestFixture fixture) {
    return fixture.seatAt(table(fixture).actionPosition()).player();
  }

  private static void expireActionClock(GameManagerTestFixture fixture) {
    table(fixture).actionDeadline(Instant.now().minusSeconds(1));
    fixture.tick();
  }

  private static void foldPlayerOnAction(GameManagerTestFixture fixture) {
    fixture.submitCommand(new PlayerActionCommand(
        fixture.gameId(), fixture.tableId(), playerOnAction(fixture).user(), new PlayerAction.Fold()));
    fixture.tick();
  }

  /** The seat that acts after the one the action is on now. */
  private static int nextToAct(GameManagerTestFixture fixture) {
    Table table = table(fixture);
    int size = table.seats().size();
    int position = table.actionPosition();
    do {
      position = position % size + 1;
    } while (table.seatAt(position).status() != Seat.Status.ACTIVE);
    return position;
  }

  @Test
  void timingOutMarksThePlayerAway() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Player player = playerOnAction(fixture);

    expireActionClock(fixture);

    assertThat(player.status()).isEqualTo(PlayerStatus.AWAY);
    assertThat(player.awayTimeouts()).isZero();
    assertThat(fixture.savedEvents()).anyMatch(e -> e instanceof PlayerTimedOut t && t.userId().equals(player.userId()));
    assertThat(fixture.savedEvents()).anyMatch(e ->
        e instanceof PlayerAwayChanged c && c.userId().equals(player.userId()) && c.away());
  }

  @Test
  void anAwayPlayerGetsTheShortActionTimer() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    int awayPosition = nextToAct(fixture);
    Player away = fixture.seatAt(awayPosition).player();
    away.status(PlayerStatus.AWAY);

    foldPlayerOnAction(fixture);

    Table table = table(fixture);
    assertThat(table.actionPosition()).isEqualTo(awayPosition);
    assertThat(fixture.seatAt(awayPosition).status()).isEqualTo(Seat.Status.ACTIVE);
    assertThat(table.actionDeadline()).isBefore(Instant.now().plusSeconds(6));
    ActionOnPlayer actionOn = (ActionOnPlayer) fixture.savedEvents().stream()
        .filter(e -> e instanceof ActionOnPlayer a && a.seatPosition() == awayPosition)
        .findFirst().orElseThrow();
    assertThat(actionOn.actionDeadline()).isEqualTo(table.actionDeadline());

    // The player after them is not away and gets the full timer.
    expireActionClock(fixture);
    assertThat(away.awayTimeouts()).isEqualTo(1);
    assertThat(table.actionDeadline()).isAfter(Instant.now().plusSeconds(20));
  }

  @Test
  void afterTwoTimeoutsWhileAwayThePlayerIsFoldedWithNoTimerWhenFacingABet() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    int awayPosition = nextToAct(fixture);
    Player away = fixture.seatAt(awayPosition).player();
    away.status(PlayerStatus.AWAY);
    away.awayTimeouts(1);

    // Second timeout while away: the third in all.
    foldPlayerOnAction(fixture);
    expireActionClock(fixture);
    assertThat(away.awayTimeouts()).isEqualTo(2);

    // Play the hand out: everyone folds to the last player.
    while (table(fixture).handPhase() == HandPhase.PRE_FLOP_BETTING) {
      foldPlayerOnAction(fixture);
    }
    startNextHand(fixture);
    assertThat(fixture.seatAt(awayPosition).cards()).as("an away player is still dealt in").isNotNull();

    // Fold around until the seat before the away player has acted: the away player is folded
    // in the same tick and the action is already past them.
    int safety = 10;
    while (fixture.seatAt(awayPosition).status() == Seat.Status.ACTIVE
        && table(fixture).handPhase() == HandPhase.PRE_FLOP_BETTING && safety-- > 0) {
      assertThat(table(fixture).actionPosition()).isNotEqualTo(awayPosition);
      foldPlayerOnAction(fixture);
    }
    assertThat(fixture.seatAt(awayPosition).status()).isEqualTo(Seat.Status.FOLDED);
    assertThat(fixture.savedEvents()).noneMatch(e ->
        e instanceof PlayerTimedOut t && t.userId().equals(away.userId())
            && t.timestamp().isAfter(table(fixture).phaseStartedAt()));
    assertThat(away.status()).isEqualTo(PlayerStatus.AWAY);
  }

  @Test
  void anAwayPlayerPastTheLimitIsCheckedWhenTheCheckIsFree() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    int bigBlindPosition = table.bigBlindPosition();
    Player away = fixture.seatAt(bigBlindPosition).player();
    away.status(PlayerStatus.AWAY);
    away.awayTimeouts(2);

    // Everyone calls the big blind: the away player has the option and nothing to call.
    while (table.handPhase() == HandPhase.PRE_FLOP_BETTING) {
      assertThat(table.actionPosition()).isNotEqualTo(bigBlindPosition);
      fixture.submitCommand(new PlayerActionCommand(
          fixture.gameId(), fixture.tableId(), playerOnAction(fixture).user(), new PlayerAction.Call(0)));
      fixture.tick();
    }

    assertThat(fixture.seatAt(bigBlindPosition).status()).isEqualTo(Seat.Status.ACTIVE);
    assertThat(fixture.savedEvents()).anyMatch(e ->
        e instanceof PlayerActed a && a.seatPosition() == bigBlindPosition && a.action() instanceof PlayerAction.Check);
    assertThat(fixture.savedEvents()).noneMatch(e -> e instanceof PlayerTimedOut);

    // On the flop someone bets: now they would have to pay to stay, so they are folded.
    fixture.tick();
    assertThat(table.handPhase()).isEqualTo(HandPhase.FLOP_BETTING);
    int safety = 10;
    while (fixture.seatAt(bigBlindPosition).status() == Seat.Status.ACTIVE && safety-- > 0) {
      assertThat(table.actionPosition()).isNotEqualTo(bigBlindPosition);
      fixture.submitCommand(new PlayerActionCommand(fixture.gameId(), fixture.tableId(),
          playerOnAction(fixture).user(),
          table.currentBet() == 0 ? new PlayerAction.Bet(100) : new PlayerAction.Call(0)));
      fixture.tick();
    }
    assertThat(fixture.seatAt(bigBlindPosition).status()).isEqualTo(Seat.Status.FOLDED);
    assertThat(fixture.savedEvents()).noneMatch(e -> e instanceof PlayerTimedOut);
  }

  @Test
  void actingBringsAnAwayPlayerBack() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Player player = playerOnAction(fixture);
    player.status(PlayerStatus.AWAY);
    player.awayTimeouts(1);

    fixture.submitCommand(new PlayerActionCommand(
        fixture.gameId(), fixture.tableId(), player.user(), new PlayerAction.Call(0)));
    fixture.tick();

    assertThat(player.status()).isEqualTo(PlayerStatus.ACTIVE);
    assertThat(player.awayTimeouts()).isZero();
    assertThat(fixture.savedEvents()).anyMatch(e ->
        e instanceof PlayerAwayChanged c && c.userId().equals(player.userId()) && !c.away());
  }

  @Test
  void imBackBringsAPlayerBackWhoIsBeingFoldedWithNoTimer() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    int awayPosition = nextToAct(fixture);
    Player away = fixture.seatAt(awayPosition).player();
    away.status(PlayerStatus.AWAY);
    away.awayTimeouts(2);

    fixture.submitCommand(new ImBack(fixture.gameId(), away.user()));
    fixture.tick();
    assertThat(away.status()).isEqualTo(PlayerStatus.ACTIVE);
    assertThat(away.awayTimeouts()).isZero();
    assertThat(fixture.savedEvents()).anyMatch(e ->
        e instanceof PlayerAwayChanged c && c.userId().equals(away.userId()) && !c.away());

    foldPlayerOnAction(fixture);
    assertThat(table(fixture).actionPosition()).isEqualTo(awayPosition);
    assertThat(fixture.seatAt(awayPosition).status()).isEqualTo(Seat.Status.ACTIVE);
    assertThat(table(fixture).actionDeadline()).isAfter(Instant.now().plusSeconds(20));
  }

  @Test
  void imBackDoesNothingForAPlayerWhoIsNotAway() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Player player = playerOnAction(fixture);
    int eventsBefore = fixture.savedEvents().size();

    fixture.submitCommand(new ImBack(fixture.gameId(), player.user()));
    fixture.tick();

    assertThat(player.status()).isEqualTo(PlayerStatus.ACTIVE);
    assertThat(fixture.savedEvents().subList(eventsBefore, fixture.savedEvents().size()))
        .noneMatch(e -> e instanceof PlayerAwayChanged);
  }

  @Test
  void aPlayerWhoLeavesWithTheActionOnThemIsFoldedAtOnce() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    int position = table(fixture).actionPosition();
    Player leaver = playerOnAction(fixture);

    fixture.submitCommand(new LeaveGame(fixture.gameId(), leaver.user()));
    fixture.tick();

    assertThat(fixture.seatAt(position).status()).isEqualTo(Seat.Status.FOLDED);
    assertThat(table(fixture).actionPosition()).isNotEqualTo(position);
    assertThat(fixture.savedEvents()).anyMatch(e ->
        e instanceof PlayerActed a && a.seatPosition() == position && a.action() instanceof PlayerAction.Fold);
    assertThat(fixture.savedEvents()).noneMatch(e -> e instanceof PlayerTimedOut);
  }

  @Test
  void aPlayerWhoLeavesIsFoldedWhenTheActionReachesThemAndLosesTheSeatAfterTheHand() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    int position = nextToAct(fixture);
    Player leaver = fixture.seatAt(position).player();

    fixture.submitCommand(new LeaveGame(fixture.gameId(), leaver.user()));
    fixture.tick();

    // Not their turn yet: the hand is not folded out of turn.
    assertThat(fixture.seatAt(position).status()).isEqualTo(Seat.Status.ACTIVE);
    assertThat(fixture.savedEvents()).noneMatch(e -> e instanceof PlayerLeft);

    // The player before them acts: the leaver is folded in the same tick.
    foldPlayerOnAction(fixture);
    assertThat(fixture.seatAt(position).status()).isEqualTo(Seat.Status.FOLDED);
    assertThat(table(fixture).actionPosition()).isNotEqualTo(position);

    // Finish the hand: the seat is kept through the review, then freed.
    while (table(fixture).handPhase() == HandPhase.PRE_FLOP_BETTING) {
      foldPlayerOnAction(fixture);
    }
    assertThat(table(fixture).handPhase()).isEqualTo(HandPhase.HAND_COMPLETE);
    assertThat(fixture.seatAt(position).player()).isNotNull();

    startNextHand(fixture);

    assertThat(fixture.seatAt(position).status()).isEqualTo(Seat.Status.EMPTY);
    assertThat(fixture.seatAt(position).player()).isNull();
    assertThat(leaver.tableId()).isNull();
    assertThat(fixture.savedEvents()).anyMatch(e ->
        e instanceof PlayerLeft l && l.userId().equals(leaver.userId())
            && fixture.tableId().equals(l.tableId()) && Integer.valueOf(position).equals(l.seatPosition()));
  }

  @Test
  void theLastLiveHandIsNotFoldedWhenItsPlayerHasLeft() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    Table table = table(fixture);
    Player bigBlind = fixture.seatAt(table.bigBlindPosition()).player();
    int chipsBefore = bigBlind.chipCount();

    fixture.submitCommand(new LeaveGame(fixture.gameId(), bigBlind.user()));
    fixture.tick();
    while (table.handPhase() == HandPhase.PRE_FLOP_BETTING) {
      foldPlayerOnAction(fixture);
    }

    assertThat(table.handPhase()).isEqualTo(HandPhase.HAND_COMPLETE);
    assertThat(bigBlind.chipCount()).as("the big blind wins the small blind").isGreaterThan(chipsBefore);
  }

  @Test
  void aPlayerWhoLeavesBetweenHandsLosesTheSeatAtOnce() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    // Three leave during the hand, so the table has too few players to deal again.
    Table table = table(fixture);
    while (table.handPhase() == HandPhase.PRE_FLOP_BETTING) {
      foldPlayerOnAction(fixture);
    }
    int kept = 0;
    Player stays = null;
    for (Seat seat : table.seats()) {
      if (seat.player() == null) continue;
      if (kept++ < 2) {
        stays = seat.player();
      } else {
        fixture.submitCommand(new LeaveGame(fixture.gameId(), seat.player().user()));
      }
    }
    fixture.tick();
    Player leaver = table.seats().stream().map(Seat::player)
        .filter(p -> p != null && p.status() == PlayerStatus.ACTIVE).findFirst().orElseThrow();
    fixture.submitCommand(new LeaveGame(fixture.gameId(), leaver.user()));
    startNextHand(fixture);
    assertThat(table.handPhase()).isEqualTo(HandPhase.WAITING_FOR_PLAYERS);

    // The one player left is waiting for others; leaving now frees the seat immediately.
    Player last = table.seats().stream().map(Seat::player)
        .filter(p -> p != null).findFirst().orElseThrow();
    assertThat(stays).isNotNull();
    fixture.submitCommand(new LeaveGame(fixture.gameId(), last.user()));
    fixture.tick();

    assertThat(table.seats()).allMatch(seat -> seat.status() == Seat.Status.EMPTY && seat.player() == null);
    assertThat(fixture.savedEvents()).anyMatch(e -> e instanceof PlayerLeft l && l.userId().equals(last.userId()));
  }

  /** Ends the review of a completed hand, so the table frees seats and deals again if it can. */
  private static void startNextHand(GameManagerTestFixture fixture) {
    Table table = table(fixture);
    assertThat(table.handPhase()).isEqualTo(HandPhase.HAND_COMPLETE);
    table.phaseStartedAt(Instant.now().minusSeconds(60));
    fixture.tick();
  }
}
