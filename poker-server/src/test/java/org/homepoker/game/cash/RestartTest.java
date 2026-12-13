package org.homepoker.game.cash;

import org.homepoker.model.command.PauseGame;
import org.homepoker.model.game.GameStatus;
import org.homepoker.model.game.HandPhase;
import org.homepoker.model.game.Table;
import org.homepoker.model.game.cash.CashGame;
import org.homepoker.model.user.User;
import org.homepoker.test.GameManagerTestFixture;
import org.homepoker.test.GameManagerTestFixture.TestableGameManager;
import org.homepoker.test.TestDataHelper;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/** What a game goes through when the server stops and starts again. */
class RestartTest {

  private static Table table(TestableGameManager manager) {
    return manager.getGame().tables().firstEntry().getValue();
  }

  @Test
  void aStoppedGameIsSavedAndNeverTicksAgain() throws Exception {
    CashGame game = GameManagerTestFixture.singleTableMidHand().manager().getGame();
    AtomicInteger saves = new AtomicInteger();
    CashGameManager manager = new CashGameManager(game, null, null, null, null) {
      @Override
      protected CashGame persistGameState(CashGame game) {
        saves.incrementAndGet();
        return game;
      }
    };

    assertThat(manager.stopAndSave(Duration.ofSeconds(1))).isTrue();
    assertThat(saves).hasValue(1);

    Table table = game.tables().firstEntry().getValue();
    Integer actionPosition = table.actionPosition();
    table.actionDeadline(Instant.now().minusSeconds(1));
    manager.processGameTick();

    assertThat(table.actionPosition()).isEqualTo(actionPosition);
    assertThat(saves).hasValue(1);
  }

  @Test
  void aGameWhoseTickIsStuckIsNotSaved() throws Exception {
    CashGame game = GameManagerTestFixture.singleTableMidHand().manager().getGame();
    game.lastModified(null); // the next tick saves
    CountDownLatch saving = new CountDownLatch(1);
    CountDownLatch release = new CountDownLatch(1);
    AtomicInteger saves = new AtomicInteger();
    CashGameManager manager = new CashGameManager(game, null, null, null, null) {
      @Override
      protected CashGame persistGameState(CashGame game) {
        saves.incrementAndGet();
        saving.countDown();
        try {
          release.await(5, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
          Thread.currentThread().interrupt();
        }
        return game;
      }
    };
    Thread tick = Thread.startVirtualThread(manager::processGameTick);
    assertThat(saving.await(5, TimeUnit.SECONDS)).isTrue();

    assertThat(manager.stopAndSave(Duration.ofMillis(50))).isFalse();
    assertThat(saves).hasValue(1);

    release.countDown();
    tick.join();
  }

  @Test
  void thePlayerToActGetsAFreshTimer() {
    CashGame game = GameManagerTestFixture.singleTableMidHand().manager().getGame();
    Table stored = game.tables().firstEntry().getValue();
    stored.actionDeadline(Instant.now().minusSeconds(60));
    Integer actionPosition = stored.actionPosition();
    HandPhase phase = stored.handPhase();

    TestableGameManager restarted = new TestableGameManager(game);
    restarted.processGameTick();

    assertThat(table(restarted).actionPosition()).isEqualTo(actionPosition);
    assertThat(table(restarted).handPhase()).isEqualTo(phase);
    assertThat(table(restarted).actionDeadline()).isAfter(Instant.now().plusSeconds(25));
  }

  @Test
  void bustedPlayersGetAFreshRebuyWindow() {
    CashGame game = GameManagerTestFixture.singleTableMidHand().manager().getGame();
    game.tables().firstEntry().getValue().rebuyDeadline(Instant.now().minusSeconds(60));

    assertThat(table(new TestableGameManager(game)).rebuyDeadline()).isAfter(Instant.now().plusSeconds(25));
  }

  @Test
  void aPauseThatWasWaitingForTheHandToEndStillHappens() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User admin = TestDataHelper.adminUser();
    fixture.submitCommand(new PauseGame(fixture.gameId(), admin));
    fixture.tick();
    assertThat(table(fixture.manager()).status()).isEqualTo(Table.Status.PAUSE_AFTER_HAND);

    TestableGameManager restarted = new TestableGameManager(fixture.manager().getGame());
    for (int i = 0; i < 200 && restarted.getGame().status() == GameStatus.ACTIVE; i++) {
      Table table = table(restarted);
      if (table.actionDeadline() != null) {
        table.actionDeadline(Instant.now().minusSeconds(1));
      }
      if (table.handPhase() == HandPhase.HAND_COMPLETE && table.phaseStartedAt() != null) {
        table.phaseStartedAt(Instant.now().minusSeconds(60));
      }
      restarted.processGameTick();
    }

    assertThat(restarted.getGame().status()).isEqualTo(GameStatus.PAUSED);
  }
}
