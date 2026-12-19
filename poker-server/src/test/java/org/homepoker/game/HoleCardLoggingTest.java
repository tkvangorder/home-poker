package org.homepoker.game;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import org.homepoker.model.command.GetTableState;
import org.homepoker.model.command.PlayerActionCommand;
import org.homepoker.model.event.PokerEvent;
import org.homepoker.model.event.table.CardsShown;
import org.homepoker.model.event.table.HoleCardsDealt;
import org.homepoker.model.event.table.ShowdownResult;
import org.homepoker.model.event.user.TableSnapshot;
import org.homepoker.model.game.PlayerAction;
import org.homepoker.model.game.Seat;
import org.homepoker.model.game.Table;
import org.homepoker.model.poker.Card;
import org.homepoker.model.poker.CardSuit;
import org.homepoker.model.poker.CardValue;
import org.homepoker.model.user.User;
import org.homepoker.poker.Deck;
import org.homepoker.test.DeckBuilder;
import org.homepoker.test.SplitPotScenarioFixture;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Plays a hand to the showdown with every log level on: no card may turn up in the log. */
class HoleCardLoggingTest {

  private final Logger logger = (Logger) LoggerFactory.getLogger("org.homepoker");
  private final ListAppender<ILoggingEvent> log = new ListAppender<>();
  private Level levelBefore;

  @BeforeEach
  void captureEverything() {
    levelBefore = logger.getLevel();
    logger.setLevel(Level.ALL);
    log.start();
    logger.addAppender(log);
  }

  @AfterEach
  void restore() {
    logger.detachAppender(log);
    logger.setLevel(levelBefore);
  }

  @Test
  void aHandPlayedToTheShowdownLeavesNoCardsInTheLog() {
    Deck deck = DeckBuilder.holdem(2)
        .holeCards(1, "As Ah")
        .holeCards(2, "Ks Kh")
        .flop("Js Tc 7d").turn("4h").river("2s")
        .build();
    SplitPotScenarioFixture fixture = SplitPotScenarioFixture.builder().stacks(1000, 1000).deck(deck).build();

    for (int i = 0; i < 50 && !sent(fixture, ShowdownResult.class); i++) {
      Table table = fixture.table();
      if (table.actionPosition() != null && table.actionDeadline() != null) {
        Seat seat = table.seatAt(table.actionPosition());
        User user = seat.player().user();
        int toCall = table.currentBet() - seat.currentBetAmount();
        fixture.submitCommand(new GetTableState(fixture.manager().gameId(), table.id(), user));
        fixture.submitCommand(new PlayerActionCommand(fixture.manager().gameId(), table.id(), user,
            toCall > 0 ? new PlayerAction.Call(toCall) : new PlayerAction.Check()));
      }
      fixture.tick();
    }

    // The hand did send every event that carries cards, and the log did mention them.
    for (Class<?> type : List.of(HoleCardsDealt.class, TableSnapshot.class, CardsShown.class, ShowdownResult.class)) {
      assertThat(sent(fixture, type)).as(type.getSimpleName()).isTrue();
    }
    List<String> lines = log.list.stream().map(ILoggingEvent::getFormattedMessage).toList();
    assertThat(lines).anyMatch(line -> line.contains("hole-cards-dealt"));

    assertThat(lines)
        .noneMatch(line -> line.matches("(?s).*\\b[2-9TJQKA][SHDC]\\b.*"))
        .noneMatch(line -> line.matches("(?is).*\\b(ace|king)s?\\b.*"));
  }

  @Test
  void aSeatCardNeverNamesItsCard() {
    Seat.SeatCard card = new Seat.SeatCard(
        new Card(CardValue.ACE, CardSuit.SPADE), true);

    assertThat(Seat.builder().cards(List.of(card)).build().toString()).contains("hidden").doesNotContain("AS");
  }

  private static boolean sent(SplitPotScenarioFixture fixture, Class<?> type) {
    for (PokerEvent event : fixture.savedEvents()) {
      if (type.isInstance(event)) {
        return true;
      }
    }
    return false;
  }
}
