package org.homepoker.game;

import org.homepoker.model.command.GetGameState;
import org.homepoker.model.command.GetTableState;
import org.homepoker.model.event.PokerEvent;
import org.homepoker.model.event.user.GameSnapshot;
import org.homepoker.model.event.user.TableSnapshot;
import org.homepoker.model.user.User;
import org.homepoker.test.GameManagerTestFixture;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Snapshots list every player in the game, and any signed-in user can ask for one. They must
 * identify the players without giving away how to contact them.
 */
class SnapshotContactDetailsTest {

  private final ObjectMapper objectMapper = JsonMapper.builder()
      .addModule(PokerEvent.pokerEventModule())
      .build();

  @Test
  void snapshotsNamePlayersButHideTheirContactDetails() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User player = fixture.player1();
    assertThat(player.email()).isNotBlank();
    assertThat(player.phone()).isNotBlank();

    fixture.submitCommand(new GetGameState(fixture.gameId(), player));
    fixture.submitCommand(new GetTableState(fixture.gameId(), fixture.tableId(), player));
    fixture.tick();

    assertNoContactDetails(fixture, GameSnapshot.class, player);
    assertNoContactDetails(fixture, TableSnapshot.class, player);
  }

  private void assertNoContactDetails(GameManagerTestFixture fixture, Class<? extends PokerEvent> type, User player) {
    PokerEvent snapshot = fixture.savedEvents().stream()
        .filter(type::isInstance)
        .reduce((first, second) -> second)
        .orElseThrow();

    assertThat(objectMapper.writeValueAsString(snapshot))
        .contains("\"id\":\"" + player.id() + "\"", "\"alias\":\"" + player.alias() + "\"")
        .doesNotContain("\"email\"", "\"phone\"", "\"roles\"", "\"password\"", player.email(), player.phone());
  }
}
