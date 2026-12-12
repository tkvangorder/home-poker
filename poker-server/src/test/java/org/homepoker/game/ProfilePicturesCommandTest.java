package org.homepoker.game;

import org.homepoker.model.command.GetProfilePictures;
import org.homepoker.model.event.PokerEvent;
import org.homepoker.model.event.user.ProfilePictures;
import org.homepoker.model.user.User;
import org.homepoker.test.GameManagerTestFixture;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class ProfilePicturesCommandTest {

  @Test
  void answersTheRequestingUserWithThePictureFileIdsOfThePlayersInTheGame() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    List<String> playerIds = List.copyOf(fixture.manager().getGame().players().keySet());
    assertThat(playerIds).hasSizeGreaterThanOrEqualTo(2);
    String first = playerIds.get(0);
    String second = playerIds.get(1);
    fixture.manager().setProfilePictureLookup(() -> Map.of(
        first, "file-1",
        second, "file-2",
        "someone-not-in-this-game", "file-3"));
    User requester = fixture.player1();

    fixture.submitCommand(new GetProfilePictures(fixture.gameId(), requester));
    fixture.tick();

    List<ProfilePictures> answers = answers(fixture.savedEvents());
    assertThat(answers).hasSize(1);
    ProfilePictures answer = answers.getFirst();
    assertThat(answer.userId()).isEqualTo(requester.id());
    assertThat(answer.gameId()).isEqualTo(fixture.gameId());
    // Only players in this game: the picture of a user who is not playing is left out.
    assertThat(answer.pictureFileIds()).containsOnly(Map.entry(first, "file-1"), Map.entry(second, "file-2"));
  }

  @Test
  void answersWithAnEmptyMapWhenNobodyHasAPicture() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();

    fixture.submitCommand(new GetProfilePictures(fixture.gameId(), fixture.player1()));
    fixture.tick();

    assertThat(answers(fixture.savedEvents())).singleElement()
        .satisfies(answer -> assertThat(answer.pictureFileIds()).isEmpty());
  }

  @Test
  void theAnswerIsNotDeliveredToOtherUsers() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    fixture.manager().setProfilePictureLookup(() -> Map.of(fixture.player1().id(), "file-1"));
    User bystander = fixture.users().bob();
    List<PokerEvent> seenByBystander = new ArrayList<>();
    // A real per-user listener: it applies the same delivery rule as the WebSocket listener.
    fixture.manager().addGameListener(new BlockingUserGameListener(bystander, Duration.ZERO) {
      @Override
      public void onEvent(PokerEvent event) {
        seenByBystander.add(event);
      }
    });

    fixture.submitCommand(new GetProfilePictures(fixture.gameId(), fixture.player1()));
    fixture.tick();

    assertThat(answers(fixture.savedEvents())).hasSize(1);
    assertThat(answers(seenByBystander)).isEmpty();
  }

  private static List<ProfilePictures> answers(List<PokerEvent> events) {
    return events.stream()
        .filter(ProfilePictures.class::isInstance)
        .map(ProfilePictures.class::cast)
        .toList();
  }
}
