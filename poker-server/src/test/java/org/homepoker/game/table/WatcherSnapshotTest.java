package org.homepoker.game.table;

import org.homepoker.lib.poker.PokerUtilities;
import org.homepoker.model.command.GetTableState;
import org.homepoker.model.command.PlayerActionCommand;
import org.homepoker.model.event.user.TableSnapshot;
import org.homepoker.model.game.HandPhase;
import org.homepoker.model.game.PlayerAction;
import org.homepoker.model.game.Seat;
import org.homepoker.model.user.User;
import org.homepoker.test.DeckBuilder;
import org.homepoker.test.SplitPotScenarioFixture;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Someone who opens the table mid-hand must see which seats hold cards and the board so far,
 * and must not learn what any hidden card is.
 */
class WatcherSnapshotTest {

  private final SplitPotScenarioFixture fixture = SplitPotScenarioFixture.builder()
      .stacks(1000, 1000, 1000)
      .deck(DeckBuilder.holdem(3)
          .holeCards(1, "7c 2d")
          .holeCards(2, "Qs Jh")
          .holeCards(3, "As Ks")
          .flop("Ah Ad 9s").turn("5d").river("3c")
          .build())
      .build();

  @Test
  void watcherSeesWhoHoldsCardsAndTheBoardButNoHoleCards() {
    runUntil(HandPhase.PRE_FLOP_BETTING);
    act(new PlayerAction.Fold());
    act(new PlayerAction.Call(25));
    act(new PlayerAction.Check());
    runUntil(HandPhase.FLOP_BETTING);

    User watcher = User.builder().id("watcher").build();
    TableSnapshot snapshot = snapshotFor(watcher);

    // Seat 1 folded: it still held a hand, and its status says it is out.
    assertThat(snapshot.seatsWithCards()).containsExactly(1, 2, 3);
    assertThat(snapshot.table().seatAt(1).status()).isEqualTo(Seat.Status.FOLDED);
    assertThat(snapshot.table().communityCards()).isEqualTo(PokerUtilities.parseCards("Ah Ad 9s"));
    assertThat(snapshot.table().seats()).allSatisfy(seat -> {
      assertThat(seat.cards()).isNull();
      assertThat(seat.pendingIntent()).isNull();
    });
    assertThat(JsonMapper.builder().build().writeValueAsString(snapshot)).doesNotContain("showCard");
  }

  @Test
  void playerWaitingForTheNextHandIsNotListed() {
    runUntil(HandPhase.PRE_FLOP_BETTING);
    // As for a seat taken after the deal.
    fixture.seatAt(3).status(Seat.Status.JOINED_WAITING);
    fixture.seatAt(3).cards(null);

    TableSnapshot snapshot = snapshotFor(fixture.seatAt(3).player().user());

    assertThat(snapshot.seatsWithCards()).containsExactly(1, 2);
    assertThat(snapshot.table().seats()).allSatisfy(seat -> assertThat(seat.cards()).isNull());
  }

  /** Commands run before the deal, and the snapshot is serialized after it. */
  @Test
  void snapshotRequestedInTheTickThatDealsCarriesNoCards() {
    // The fixture has already dealt: put the table back to between hands.
    fixture.table().handPhase(HandPhase.WAITING_FOR_PLAYERS);
    fixture.table().seats().forEach(seat -> seat.cards(null).currentBetAmount(0));

    TableSnapshot snapshot = snapshotFor(User.builder().id("watcher").build());

    assertThat(fixture.seatAt(1).cards()).as("the hand was dealt in the snapshot's tick").hasSize(2);
    // The listener has the event only after the deal, just as the WebSocket does.
    assertThat(JsonMapper.builder().build().writeValueAsString(snapshot)).doesNotContain("showCard");
    assertThat(snapshot.seatsWithCards()).isEmpty();
  }

  /** The player's own seat must agree with the list too, whatever happens later in the tick. */
  @Test
  void ownSeatIsCopiedAsWell() {
    runUntil(HandPhase.PRE_FLOP_BETTING);
    TableSnapshot snapshot = snapshotFor(fixture.seatAt(2).player().user());

    fixture.seatAt(2).cards(null);
    fixture.table().communityCards().addAll(PokerUtilities.parseCards("Ah"));

    assertThat(snapshot.seatsWithCards()).contains(2);
    assertThat(snapshot.table().seatAt(2).cards()).hasSize(2);
    assertThat(snapshot.table().communityCards()).isEmpty();
  }

  private TableSnapshot snapshotFor(User user) {
    fixture.submitCommand(new GetTableState(fixture.game().id(), fixture.tableId(), user));
    fixture.tick();
    TableSnapshot snapshot = fixture.savedEvents().stream()
        .filter(TableSnapshot.class::isInstance).map(TableSnapshot.class::cast).toList().getLast();
    assertThat(snapshot.userId()).isEqualTo(user.id());
    return snapshot;
  }

  private void act(PlayerAction action) {
    User user = fixture.seatAt(fixture.table().actionPosition()).player().user();
    fixture.submitCommand(new PlayerActionCommand(fixture.game().id(), fixture.tableId(), user, action));
    fixture.tick();
  }

  private void runUntil(HandPhase phase) {
    for (int i = 0; i < 20 && fixture.table().handPhase() != phase; i++) {
      fixture.tick();
    }
    assertThat(fixture.table().handPhase()).isEqualTo(phase);
  }
}
