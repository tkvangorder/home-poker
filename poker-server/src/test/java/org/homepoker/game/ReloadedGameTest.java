package org.homepoker.game;

import org.homepoker.model.command.BuyIn;
import org.homepoker.model.command.PlayerActionCommand;
import org.homepoker.model.game.HandPhase;
import org.homepoker.model.game.Player;
import org.homepoker.model.game.PlayerAction;
import org.homepoker.model.game.Seat;
import org.homepoker.model.game.Table;
import org.homepoker.test.GameManagerTestFixture;
import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A game picked up again after a server restart must behave like one that never stopped.
 * In particular the player in a seat and the player in {@code game.players()} have to be
 * one object: buy-ins change the latter, the table deals from the former.
 */
class ReloadedGameTest {

  @Test
  void seatsShareTheGamesPlayerObjectsAfterAReload() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHandReloadedFromStorage();
    Table table = fixture.manager().getGame().tables().get(fixture.tableId());

    for (Seat seat : table.seats()) {
      if (seat.player() != null) {
        assertThat(seat.player()).isSameAs(fixture.manager().getGame().players().get(seat.player().userId()));
      }
    }
  }

  @Test
  void rebuyAfterAReloadReachesTheTableAndTheNextHandIsDealt() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHandReloadedFromStorage();
    Table table = fixture.manager().getGame().tables().get(fixture.tableId());

    // Fold the hand around, then leave everyone but the winner broke.
    int bigBlind = table.bigBlindPosition();
    while (table.handPhase() == HandPhase.PRE_FLOP_BETTING) {
      Seat seat = table.seatAt(table.actionPosition());
      fixture.submitCommand(new PlayerActionCommand(
          fixture.gameId(), fixture.tableId(), seat.player().user(), new PlayerAction.Fold()));
      fixture.tick();
    }
    Player rebuyer = null;
    for (int pos = 1; pos <= table.numberOfSeats(); pos++) {
      Player player = table.seatAt(pos).player();
      if (player != null && pos != bigBlind) {
        player.chipCount(0);
        rebuyer = player;
      }
    }
    table.phaseStartedAt(Instant.now().minusSeconds(60));
    fixture.tick();
    assertThat(table.handPhase()).isEqualTo(HandPhase.PREDEAL);

    // One of them rebuys; the rest run out of time.
    fixture.submitCommand(new BuyIn(fixture.gameId(), rebuyer.user(), 5000));
    fixture.tick();
    table.rebuyDeadline(Instant.now().minusSeconds(1));
    fixture.tick();

    assertThat(table.numberOfPlayers()).isEqualTo(2);
    assertThat(table.handPhase()).as("two players have chips, so a hand is dealt")
        .isEqualTo(HandPhase.PRE_FLOP_BETTING);
    assertThat(table.handNumber()).isEqualTo(2);
  }
}
