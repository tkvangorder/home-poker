package org.homepoker.game;

import org.homepoker.model.command.SendChatMessage;
import org.homepoker.model.event.PokerEvent;
import org.homepoker.model.event.game.ChatMessage;
import org.homepoker.model.event.user.UserMessage;
import org.homepoker.model.user.User;
import org.homepoker.test.GameManagerTestFixture;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class ChatMessageCommandTest {

  @Test
  void aPlayersMessageIsBroadcastToTheGameTrimmed() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User sender = fixture.player1();

    fixture.submitCommand(new SendChatMessage(fixture.gameId(), sender, "  nice hand \n"));
    fixture.tick();

    assertThat(chat(fixture.savedEvents())).singleElement().satisfies(message -> {
      assertThat(message.gameId()).isEqualTo(fixture.gameId());
      assertThat(message.userId()).isEqualTo(sender.id());
      assertThat(message.message()).isEqualTo("nice hand");
      assertThat(message.sequenceNumber()).isPositive();
    });
  }

  @Test
  void aMessageOfTheMaximumLengthIsAccepted() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    String longest = "x".repeat(SendChatMessage.MAX_MESSAGE_LENGTH);

    fixture.submitCommand(new SendChatMessage(fixture.gameId(), fixture.player1(), longest));
    fixture.tick();

    assertThat(chat(fixture.savedEvents())).singleElement()
        .satisfies(message -> assertThat(message.message()).isEqualTo(longest));
  }

  @Test
  void aMessageThatIsTooLongIsRejected() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User sender = fixture.player1();

    fixture.submitCommand(new SendChatMessage(fixture.gameId(), sender,
        "x".repeat(SendChatMessage.MAX_MESSAGE_LENGTH + 1)));
    fixture.tick();

    assertThat(chat(fixture.savedEvents())).isEmpty();
    assertThat(rejections(fixture.savedEvents(), sender)).singleElement()
        .satisfies(rejection -> assertThat(rejection.message()).contains("cannot be longer than 500"));
  }

  @Test
  void aBlankOrMissingMessageIsRejected() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User sender = fixture.player1();

    fixture.submitCommand(new SendChatMessage(fixture.gameId(), sender, "   \t\n"));
    fixture.submitCommand(new SendChatMessage(fixture.gameId(), sender, null));
    fixture.tick();

    assertThat(chat(fixture.savedEvents())).isEmpty();
    assertThat(rejections(fixture.savedEvents(), sender)).hasSize(2)
        .allSatisfy(rejection -> assertThat(rejection.message()).contains("cannot be empty"));
  }

  @Test
  void someoneWhoHasNotJoinedTheGameCannotChat() {
    GameManagerTestFixture fixture = GameManagerTestFixture.emptyGame();
    User outsider = fixture.users().alice();

    fixture.submitCommand(new SendChatMessage(fixture.gameId(), outsider, "hello"));
    fixture.tick();

    assertThat(chat(fixture.savedEvents())).isEmpty();
    assertThat(rejections(fixture.savedEvents(), outsider)).singleElement()
        .satisfies(rejection -> assertThat(rejection.message()).contains("not joined"));
  }

  @Test
  void aPlayerCanChatBeforeTheGameStarts() {
    GameManagerTestFixture fixture = GameManagerTestFixture.emptyGame();
    User alice = fixture.users().alice();
    fixture.joinGame(alice);

    fixture.submitCommand(new SendChatMessage(fixture.gameId(), alice, "anyone here?"));
    fixture.tick();

    assertThat(chat(fixture.savedEvents())).singleElement()
        .satisfies(message -> assertThat(message.userId()).isEqualTo(alice.id()));
  }

  private static List<ChatMessage> chat(List<PokerEvent> events) {
    return events.stream()
        .filter(ChatMessage.class::isInstance)
        .map(ChatMessage.class::cast)
        .toList();
  }

  private static List<UserMessage> rejections(List<PokerEvent> events, User user) {
    return events.stream()
        .filter(UserMessage.class::isInstance)
        .map(UserMessage.class::cast)
        .filter(message -> message.userId().equals(user.id()))
        .toList();
  }
}
