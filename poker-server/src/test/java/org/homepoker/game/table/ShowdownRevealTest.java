package org.homepoker.game.table;

import org.homepoker.game.GameSettings;
import org.homepoker.lib.poker.PokerUtilities;
import org.homepoker.model.command.GetTableState;
import org.homepoker.model.command.PlayerActionCommand;
import org.homepoker.model.command.PlayerIntent;
import org.homepoker.model.command.ShowCards;
import org.homepoker.model.event.PokerEvent;
import org.homepoker.model.event.table.CardsShown;
import org.homepoker.model.event.table.CommunityCardsDealt;
import org.homepoker.model.event.table.HoleCardsDealt;
import org.homepoker.model.event.table.ShowdownResult;
import org.homepoker.model.event.user.TableSnapshot;
import org.homepoker.model.game.HandPhase;
import org.homepoker.model.game.PlayerAction;
import org.homepoker.model.game.Seat;
import org.homepoker.model.game.Seat.SeatCard;
import org.homepoker.model.game.Table;
import org.homepoker.model.poker.Card;
import org.homepoker.model.user.User;
import org.homepoker.poker.Deck;
import org.homepoker.test.DeckBuilder;
import org.homepoker.test.SplitPotScenarioFixture;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The showdown: which hands the server turns face up and in what order, how it is paced, and
 * what a player may show by choice. Every test also guards the hole-card invariant: a card
 * nobody chose (or had) to show never reaches another player.
 * <p>
 * Fixture layout with three players: seat 1 is the dealer, seat 2 the small blind, seat 3 the
 * big blind, so the showdown order is 2, 3, 1.
 */
class ShowdownRevealTest {

  /** Seat 3 has the best hand, seat 2 the second best, seat 1 the worst. */
  private static Deck bigBlindWins() {
    return DeckBuilder.holdem(3)
        .holeCards(1, "7c 2d")
        .holeCards(2, "Qs Jh")
        .holeCards(3, "As Ks")
        .flop("Ah Ad 9s").turn("5d").river("3c")
        .build();
  }

  /** Seat 2 (the small blind) has the best hand. */
  private static Deck smallBlindWins() {
    return DeckBuilder.holdem(3)
        .holeCards(1, "7c 2d")
        .holeCards(2, "As Ks")
        .holeCards(3, "Qs Jh")
        .flop("Ah Ad 9s").turn("5d").river("3c")
        .build();
  }

  private static SplitPotScenarioFixture fixture(Deck deck) {
    return SplitPotScenarioFixture.builder().stacks(1000, 1000, 1000).deck(deck).build();
  }

  @Test
  void showsHandsFromTheSmallBlindUpToTheWinner() {
    SplitPotScenarioFixture fixture = fixture(bigBlindWins());

    ShowdownWinningCardsTest.runUntilHandComplete(fixture);

    List<CardsShown> shown = eventsOf(fixture, CardsShown.class);
    assertThat(shown).extracting(CardsShown::seatPosition).containsExactly(2, 3);
    assertThat(cardsOf(shown.get(0))).isEqualTo(PokerUtilities.parseCards("Qs Jh"));
    assertThat(cardsOf(shown.get(1))).isEqualTo(PokerUtilities.parseCards("As Ks"));
    assertThat(shown.get(0).cards()).extracting(CardsShown.ShownCard::cardIndex).containsExactly(0, 1);
    assertThat(shown).allSatisfy(e -> assertThat(e.handDescription()).isNotBlank());
    assertThat(shown.get(1).handDescription()).startsWith("THREE_OF_A_KIND");
    // Control for assertNeverBroadcast: this is how a card looks inside a serialized event.
    JsonMapper mapper = JsonMapper.builder().build();
    assertThat(mapper.writeValueAsString(shown.get(0)))
        .contains(mapper.writeValueAsString(PokerUtilities.parseCards("Qs").getFirst()));

    // The winner is announced only after the hands are on the table.
    List<PokerEvent> events = fixture.savedEvents();
    int result = indexOfFirst(events, ShowdownResult.class);
    assertThat(result).isGreaterThan(events.indexOf(shown.get(1)));

    // Seat 1 acts after the winner: its hand stays face down.
    assertThat(fixture.seatAt(1).cards()).extracting(SeatCard::showCard).containsExactly(false, false);
    assertNeverBroadcast(fixture, "7c 2d");
  }

  @Test
  void aWinningSmallBlindIsTheOnlyHandShown() {
    SplitPotScenarioFixture fixture = fixture(smallBlindWins());

    ShowdownWinningCardsTest.runUntilHandComplete(fixture);

    assertThat(eventsOf(fixture, CardsShown.class)).extracting(CardsShown::seatPosition).containsExactly(2);
    assertNeverBroadcast(fixture, "7c 2d Qs Jh");
  }

  @Test
  void aFoldedHandIsSkippedAndNeverShown() {
    SplitPotScenarioFixture fixture = fixture(bigBlindWins());
    act(fixture, new PlayerAction.Call(0)); // seat 1
    act(fixture, new PlayerAction.Fold());  // seat 2, the small blind
    act(fixture, new PlayerAction.Check()); // seat 3

    ShowdownWinningCardsTest.runUntilHandComplete(fixture);

    // The order starts at the small blind, who folded: the first live hand is seat 3, the winner.
    assertThat(eventsOf(fixture, CardsShown.class)).extracting(CardsShown::seatPosition).containsExactly(3);
    assertNeverBroadcast(fixture, "Qs Jh 7c 2d");
  }

  @Test
  void winningBackAnUncalledBetDoesNotPutALosingHandOnShow() {
    // Heads-up: seat 1 is the dealer and small blind with 100, seat 2 the big blind with 1000.
    Deck deck = DeckBuilder.holdem(2)
        .holeCards(1, "As Ah")
        .holeCards(2, "7c 2d")
        .flop("Ks 9d 5h").turn("3c").river("Js")
        .build();
    SplitPotScenarioFixture fixture = SplitPotScenarioFixture.builder().stacks(100, 1000).deck(deck).build();
    runUntilPhase(fixture, HandPhase.RIVER_BETTING);
    act(fixture, new PlayerAction.Bet(500)); // seat 2 bets more than seat 1 has
    act(fixture, new PlayerAction.Call(0));  // seat 1 calls all in for its last 50

    ShowdownWinningCardsTest.runUntilHandComplete(fixture);

    // Seat 2 gets 450 back that nobody could call. That is not winning a showdown.
    ShowdownResult result = eventsOf(fixture, ShowdownResult.class).getLast();
    assertThat(result.potResults()).hasSize(2);
    ShowdownResult.Winner refund = result.potResults().get(1).winners().getFirst();
    assertThat(refund.seatPosition()).isEqualTo(2);
    assertThat(refund.amount()).isEqualTo(450);
    assertThat(refund.handDescription()).isEqualTo("Uncontested");
    assertThat(refund.winningCards()).isEmpty();

    // The board was complete when the betting ended, so this is an ordinary showdown.
    assertThat(eventsOf(fixture, CardsShown.class)).extracting(CardsShown::seatPosition).containsExactly(1);
    assertNeverBroadcast(fixture, "7c 2d");
  }

  @Test
  void anAllInWithCardsToComeShowsEveryHandThenRunsOutTheBoard() {
    SplitPotScenarioFixture fixture = SplitPotScenarioFixture.builder()
        .stacks(1000, 1000, 1000)
        .deck(bigBlindWins())
        .showdownRevealMilliseconds(60_000)
        .build();
    act(fixture, new PlayerAction.Raise(1000)); // seat 1 all in
    act(fixture, new PlayerAction.Call(0));     // seat 2 all in
    act(fixture, new PlayerAction.Fold());      // seat 3 folds the best hand

    // Both live hands are face up at once, small blind first, before any board card.
    assertThat(fixture.table().handPhase()).isEqualTo(HandPhase.SHOWDOWN);
    List<CardsShown> shown = eventsOf(fixture, CardsShown.class);
    assertThat(shown).extracting(CardsShown::seatPosition).containsExactly(2, 1);
    assertThat(shown).allSatisfy(e -> assertThat(e.handDescription()).isNull());
    assertThat(eventsOf(fixture, CommunityCardsDealt.class)).isEmpty();

    // Then one street per step.
    stepShowdown(fixture);
    assertThat(fixture.table().communityCards()).hasSize(3);
    fixture.tick(); // the pause is not over
    assertThat(fixture.table().communityCards()).hasSize(3);
    stepShowdown(fixture);
    assertThat(fixture.table().communityCards()).hasSize(4);
    stepShowdown(fixture);
    assertThat(fixture.table().communityCards()).hasSize(5);
    assertThat(eventsOf(fixture, CommunityCardsDealt.class)).extracting(CommunityCardsDealt::phase)
        .containsExactly(HandPhase.FLOP, HandPhase.TURN, HandPhase.RIVER);
    assertThat(eventsOf(fixture, ShowdownResult.class)).isEmpty();

    // And the pots are awarded; nothing more is turned over.
    stepShowdown(fixture);
    assertThat(fixture.table().handPhase()).isEqualTo(HandPhase.HAND_COMPLETE);
    assertThat(eventsOf(fixture, ShowdownResult.class)).hasSize(1);
    assertThat(eventsOf(fixture, CardsShown.class)).hasSize(2);
    assertNeverBroadcast(fixture, "As Ks"); // the folded hand
  }

  @Test
  void anAllInCalledByAPlayerWithChipsBehindAlsoRunsOutFaceUp() {
    // Seat 1 has 100; seat 2 covers. Nobody is left to bet against seat 2.
    Deck deck = DeckBuilder.holdem(2)
        .holeCards(1, "As Ah")
        .holeCards(2, "7c 2d")
        .flop("Ks 9d 5h").turn("3c").river("Js")
        .build();
    SplitPotScenarioFixture fixture = SplitPotScenarioFixture.builder().stacks(100, 1000).deck(deck).build();
    act(fixture, new PlayerAction.Raise(100)); // seat 1 all in
    act(fixture, new PlayerAction.Call(0));    // seat 2 calls

    ShowdownWinningCardsTest.runUntilHandComplete(fixture);

    List<PokerEvent> events = fixture.savedEvents();
    assertThat(eventsOf(fixture, CardsShown.class)).extracting(CardsShown::seatPosition).containsExactly(1, 2);
    assertThat(indexOfFirst(events, CommunityCardsDealt.class))
        .isGreaterThan(events.indexOf(eventsOf(fixture, CardsShown.class).getLast()));
    assertThat(fixture.table().communityCards()).hasSize(5);
  }

  @Test
  void twoPlayersWhoCanStillBetASidePotPlayOnWithHandsHidden() {
    // Seat 1 is all in for 100; seats 2 and 3 both have chips behind.
    SplitPotScenarioFixture fixture = SplitPotScenarioFixture.builder()
        .stacks(100, 1000, 1000)
        .deck(bigBlindWins())
        .build();
    act(fixture, new PlayerAction.Raise(100)); // seat 1 all in
    act(fixture, new PlayerAction.Call(0));    // seat 2
    act(fixture, new PlayerAction.Call(0));    // seat 3
    fixture.tick();

    assertThat(fixture.table().handPhase()).isEqualTo(HandPhase.FLOP_BETTING);
    assertThat(eventsOf(fixture, CardsShown.class)).isEmpty();
    assertThat(snapshotFor(fixture, 2).seatAt(1).cards()).isNull();
  }

  @Test
  void aSnapshotHidesAnotherPlayersPendingIntent() {
    SplitPotScenarioFixture fixture = fixture(bigBlindWins());
    // Seat 3 is not on the clock and pre-selects an action.
    fixture.submitCommand(new PlayerIntent(
        fixture.game().id(), fixture.tableId(), userAt(fixture, 3), new PlayerAction.Check()));
    fixture.tick();
    assertThat(fixture.seatAt(3).pendingIntent()).isNotNull();

    assertThat(snapshotFor(fixture, 2).seatAt(3).pendingIntent()).isNull();
    assertThat(snapshotFor(fixture, 3).seatAt(3).pendingIntent()).isNotNull();
  }

  @Test
  void aSnapshotDuringTheShowdownShowsOnlyTheHandsAlreadyTurnedOver() {
    SplitPotScenarioFixture fixture = SplitPotScenarioFixture.builder()
        .stacks(1000, 1000, 1000)
        .deck(bigBlindWins())
        .showdownRevealMilliseconds(60_000)
        .build();
    runUntilPhase(fixture, HandPhase.SHOWDOWN);
    stepShowdown(fixture); // seat 2 is shown; seat 3 is next, seat 1 never will be

    Table seen = snapshotFor(fixture, 1);

    assertThat(seen.seatAt(2).cards()).extracting(SeatCard::card).isEqualTo(PokerUtilities.parseCards("Qs Jh"));
    assertThat(seen.seatAt(3).cards()).isNull();
    assertThat(snapshotFor(fixture, 2).seatAt(1).cards()).isNull();
  }

  @Test
  void theServerPacesTheShowdownOneHandAtATime() {
    SplitPotScenarioFixture fixture = SplitPotScenarioFixture.builder()
        .stacks(1000, 1000, 1000)
        .deck(bigBlindWins())
        .showdownRevealMilliseconds(60_000)
        .build();

    runUntilPhase(fixture, HandPhase.SHOWDOWN);

    // Nothing is shown and no chips move until the first pause is over.
    fixture.tick();
    assertThat(eventsOf(fixture, CardsShown.class)).isEmpty();

    stepShowdown(fixture);
    assertThat(eventsOf(fixture, CardsShown.class)).extracting(CardsShown::seatPosition).containsExactly(2);
    fixture.tick(); // the pause is not over: nothing more happens
    assertThat(eventsOf(fixture, CardsShown.class)).hasSize(1);

    stepShowdown(fixture);
    assertThat(eventsOf(fixture, CardsShown.class)).extracting(CardsShown::seatPosition).containsExactly(2, 3);
    assertThat(eventsOf(fixture, ShowdownResult.class)).isEmpty();
    assertThat(fixture.table().handPhase()).isEqualTo(HandPhase.SHOWDOWN);
    assertThat(fixture.seatAt(3).player().chipCount()).isEqualTo(950);

    stepShowdown(fixture);
    assertThat(eventsOf(fixture, ShowdownResult.class)).hasSize(1);
    assertThat(fixture.table().handPhase()).isEqualTo(HandPhase.HAND_COMPLETE);
    assertThat(fixture.seatAt(3).player().chipCount()).isEqualTo(1100);
  }

  @Test
  void aHandShownByChoiceDuringTheShowdownIsNotShownAgain() {
    SplitPotScenarioFixture fixture = SplitPotScenarioFixture.builder()
        .stacks(1000, 1000, 1000)
        .deck(bigBlindWins())
        .showdownRevealMilliseconds(60_000)
        .build();
    runUntilPhase(fixture, HandPhase.SHOWDOWN);

    // The winner tables their hand before the dealer gets to them.
    show(fixture, 3, null);
    assertThat(eventsOf(fixture, CardsShown.class)).extracting(CardsShown::seatPosition).containsExactly(3);

    stepShowdown(fixture); // seat 2
    stepShowdown(fixture); // nothing left to show: the pots are awarded
    assertThat(eventsOf(fixture, CardsShown.class)).extracting(CardsShown::seatPosition).containsExactly(3, 2);
    assertThat(fixture.table().handPhase()).isEqualTo(HandPhase.HAND_COMPLETE);
  }

  @Test
  void aPlayerMayShowOneCardAndOnlyThatCardIsBroadcast() {
    SplitPotScenarioFixture fixture = fixture(bigBlindWins());
    ShowdownWinningCardsTest.runUntilHandComplete(fixture);

    show(fixture, 1, List.of(1));

    CardsShown event = eventsOf(fixture, CardsShown.class).getLast();
    assertThat(event.seatPosition()).isEqualTo(1);
    assertThat(event.userId()).isEqualTo(userAt(fixture, 1).id());
    assertThat(event.cards()).containsExactly(new CardsShown.ShownCard(1, PokerUtilities.parseCards("2d").getFirst()));
    assertThat(event.handDescription()).isNull();
    assertNeverBroadcast(fixture, "7c");

    // Showing the same card again tells the table nothing new.
    int before = eventsOf(fixture, CardsShown.class).size();
    show(fixture, 1, List.of(1));
    assertThat(eventsOf(fixture, CardsShown.class)).hasSize(before);

    // The other card later: the event lists everything face up.
    show(fixture, 1, List.of(0));
    assertThat(cardsOf(eventsOf(fixture, CardsShown.class).getLast())).isEqualTo(PokerUtilities.parseCards("7c 2d"));
  }

  @Test
  void aTableSnapshotShowsAnotherPlayerOnlyTheFaceUpCards() {
    SplitPotScenarioFixture fixture = fixture(bigBlindWins());
    ShowdownWinningCardsTest.runUntilHandComplete(fixture);

    // Seat 2 looks at the table: seat 3 was shown, seat 1 was not.
    Table seen = snapshotFor(fixture, 2);
    assertThat(seen.seatAt(2).cards()).hasSize(2);
    assertThat(seen.seatAt(3).cards()).extracting(SeatCard::card).isEqualTo(PokerUtilities.parseCards("As Ks"));
    assertThat(seen.seatAt(1).cards()).isNull();
    assertThat(seen.seats()).filteredOn(s -> s != seen.seatAt(2)).allSatisfy(s -> assertThat(s.pendingIntent()).isNull());

    // Seat 1 shows one card: that card, and no other, appears.
    show(fixture, 1, List.of(0));
    Table after = snapshotFor(fixture, 2);
    assertThat(after.seatAt(1).cards()).extracting(SeatCard::card).isEqualTo(PokerUtilities.parseCards("7c"));
    assertThat(JsonMapper.builder().build().writeValueAsString(after)).doesNotContain("\"TWO\"");
  }

  @Test
  void duringTheHandASnapshotHidesEveryOtherPlayersCards() {
    SplitPotScenarioFixture fixture = fixture(bigBlindWins());

    Table seen = snapshotFor(fixture, 2);

    assertThat(seen.seatAt(2).cards()).hasSize(2);
    assertThat(seen.seatAt(1).cards()).isNull();
    assertThat(seen.seatAt(3).cards()).isNull();
  }

  @Test
  void anyoneMayShowAfterAHandWonWithoutAShowdown() {
    SplitPotScenarioFixture fixture = fixture(bigBlindWins());
    // Seat 1 and seat 2 fold; the big blind wins without showing.
    act(fixture, new PlayerAction.Fold());
    act(fixture, new PlayerAction.Fold());
    assertThat(fixture.table().handPhase()).isEqualTo(HandPhase.HAND_COMPLETE);
    assertThat(eventsOf(fixture, CardsShown.class)).isEmpty();

    show(fixture, 1, null);     // a folded hand, both cards
    show(fixture, 3, List.of(0)); // the winner, one card

    List<CardsShown> shown = eventsOf(fixture, CardsShown.class);
    assertThat(shown).extracting(CardsShown::seatPosition).containsExactly(1, 3);
    assertThat(cardsOf(shown.get(0))).isEqualTo(PokerUtilities.parseCards("7c 2d"));
    assertThat(cardsOf(shown.get(1))).isEqualTo(PokerUtilities.parseCards("As"));
    assertNeverBroadcast(fixture, "Qs Jh Ks");
  }

  @Test
  void aCardShownLateInTheReviewKeepsTheReviewOpen() {
    SplitPotScenarioFixture fixture = fixture(bigBlindWins());
    ShowdownWinningCardsTest.runUntilHandComplete(fixture);
    int review = GameSettings.TEXAS_HOLDEM_SETTINGS.reviewHandTimeSeconds();
    int afterShow = GameSettings.TEXAS_HOLDEM_SETTINGS.showCardsReviewSeconds();
    // One second of the review is left.
    fixture.table().phaseStartedAt(Instant.now().minusSeconds(review - 1));

    show(fixture, 1, List.of(0));

    assertThat(fixture.table().handPhase()).isEqualTo(HandPhase.HAND_COMPLETE);
    Instant reviewEnds = fixture.table().phaseStartedAt().plusSeconds(review);
    assertThat(reviewEnds).isBetween(
        Instant.now().plusSeconds(afterShow - 2), Instant.now().plusSeconds(afterShow + 1));

    // Showing a card that is already face up changes nothing.
    Instant started = fixture.table().phaseStartedAt();
    show(fixture, 1, List.of(0));
    assertThat(fixture.table().phaseStartedAt()).isEqualTo(started);
  }

  @Test
  void aCardShownEarlyInTheReviewDoesNotShortenIt() {
    SplitPotScenarioFixture fixture = fixture(bigBlindWins());
    ShowdownWinningCardsTest.runUntilHandComplete(fixture);
    Instant started = fixture.table().phaseStartedAt();

    show(fixture, 1, null);

    assertThat(fixture.table().phaseStartedAt()).isEqualTo(started);
  }

  @Test
  void cardsCannotBeShownWhileTheHandIsBeingPlayed() {
    SplitPotScenarioFixture fixture = fixture(bigBlindWins());

    show(fixture, 1, null);

    assertThat(eventsOf(fixture, CardsShown.class)).isEmpty();
    assertThat(fixture.seatAt(1).cards()).extracting(SeatCard::showCard).containsExactly(false, false);
  }

  @Test
  void anUnknownCardIndexIsRejected() {
    SplitPotScenarioFixture fixture = fixture(bigBlindWins());
    ShowdownWinningCardsTest.runUntilHandComplete(fixture);

    show(fixture, 1, List.of(2));

    assertThat(eventsOf(fixture, CardsShown.class)).extracting(CardsShown::seatPosition).doesNotContain(1);
    assertThat(fixture.seatAt(1).cards()).extracting(SeatCard::showCard).containsExactly(false, false);
  }

  // ---- helpers ----

  private static User userAt(SplitPotScenarioFixture fixture, int position) {
    return fixture.seatAt(position).player().user();
  }

  private static void show(SplitPotScenarioFixture fixture, int position, List<Integer> cardIndexes) {
    fixture.submitCommand(new ShowCards(
        fixture.game().id(), fixture.tableId(), userAt(fixture, position), cardIndexes));
    fixture.tick();
  }

  private static void act(SplitPotScenarioFixture fixture, PlayerAction action) {
    Seat seat = fixture.seatAt(fixture.table().actionPosition());
    fixture.submitCommand(new PlayerActionCommand(
        fixture.game().id(), fixture.tableId(), seat.player().user(), action));
    fixture.tick();
  }

  /** Checks or calls for whoever is on the clock until the table reaches {@code phase}. */
  private static void runUntilPhase(SplitPotScenarioFixture fixture, HandPhase phase) {
    for (int i = 0; i < 100; i++) {
      Table table = fixture.table();
      if (table.handPhase() == phase) return;
      Integer position = table.actionPosition();
      if (position == null || table.seatAt(position).isAllIn()) {
        fixture.tick();
        continue;
      }
      act(fixture, table.seatAt(position).currentBetAmount() >= table.currentBet()
          ? new PlayerAction.Check()
          : new PlayerAction.Call(0));
    }
    throw new AssertionError("Table did not reach " + phase);
  }

  /** Lets the showdown's pause run out, then ticks once. */
  private static void stepShowdown(SplitPotScenarioFixture fixture) {
    fixture.table().phaseStartedAt(Instant.now().minusSeconds(120));
    fixture.tick();
  }

  private static Table snapshotFor(SplitPotScenarioFixture fixture, int position) {
    User user = userAt(fixture, position);
    fixture.submitCommand(new GetTableState(fixture.game().id(), fixture.tableId(), user));
    fixture.tick();
    TableSnapshot snapshot = eventsOf(fixture, TableSnapshot.class).getLast();
    assertThat(snapshot.userId()).isEqualTo(user.id());
    return snapshot.table();
  }

  private static <E> List<E> eventsOf(SplitPotScenarioFixture fixture, Class<E> type) {
    return fixture.savedEvents().stream().filter(type::isInstance).map(type::cast).toList();
  }

  private static int indexOfFirst(List<PokerEvent> events, Class<?> type) {
    for (int i = 0; i < events.size(); i++) {
      if (type.isInstance(events.get(i))) return i;
    }
    return -1;
  }

  private static List<Card> cardsOf(CardsShown event) {
    return event.cards().stream().map(CardsShown.ShownCard::card).toList();
  }

  /**
   * None of {@code cards} appears in anything sent to the table. The private
   * {@link HoleCardsDealt} to the player who holds them is the only event allowed to carry
   * them; snapshots are left to the tests that check what each player sees in one.
   */
  private static void assertNeverBroadcast(SplitPotScenarioFixture fixture, String cards) {
    JsonMapper mapper = JsonMapper.builder().build();
    for (PokerEvent event : fixture.savedEvents()) {
      if (event instanceof HoleCardsDealt || event instanceof TableSnapshot) continue;
      String json = mapper.writeValueAsString(event);
      for (Card hidden : PokerUtilities.parseCards(cards)) {
        assertThat(json)
            .as("%s must not carry %s", event.getClass().getSimpleName(), hidden)
            .doesNotContain(mapper.writeValueAsString(hidden));
      }
    }
  }
}
