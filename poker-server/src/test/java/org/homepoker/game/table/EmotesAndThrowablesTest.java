package org.homepoker.game.table;

import org.homepoker.model.command.SendEmote;
import org.homepoker.model.command.ThrowItem;
import org.homepoker.model.event.PokerEvent;
import org.homepoker.model.event.table.ItemThrown;
import org.homepoker.model.event.table.PlayerEmoted;
import org.homepoker.model.event.user.UserMessage;
import org.homepoker.model.game.Emote;
import org.homepoker.model.game.ThrowableItem;
import org.homepoker.model.user.User;
import org.homepoker.test.GameManagerTestFixture;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class EmotesAndThrowablesTest {

  @Test
  void anEmoteIsBroadcastToTheTableWithTheSendersSeat() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User sender = fixture.player1();

    fixture.submitCommand(new SendEmote(fixture.gameId(), fixture.tableId(), sender, Emote.NICE_HAND));
    fixture.tick();

    assertThat(events(fixture, PlayerEmoted.class)).singleElement().satisfies(event -> {
      assertThat(event.gameId()).isEqualTo(fixture.gameId());
      assertThat(event.tableId()).isEqualTo(fixture.tableId());
      assertThat(event.seatPosition()).isEqualTo(1);
      assertThat(event.userId()).isEqualTo(sender.id());
      assertThat(event.emote()).isEqualTo(Emote.NICE_HAND);
      assertThat(event.sequenceNumber()).isPositive();
    });
  }

  @Test
  void aSecondEmoteStraightAfterTheFirstIsRejected() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User sender = fixture.player1();

    fixture.submitCommand(new SendEmote(fixture.gameId(), fixture.tableId(), sender, Emote.LAUGH));
    fixture.submitCommand(new SendEmote(fixture.gameId(), fixture.tableId(), sender, Emote.TILT));
    fixture.tick();

    assertThat(events(fixture, PlayerEmoted.class)).singleElement()
        .satisfies(event -> assertThat(event.emote()).isEqualTo(Emote.LAUGH));
    assertThat(rejections(fixture, sender)).singleElement()
        .satisfies(rejection -> assertThat(rejection.message()).contains("Wait a moment"));
  }

  @Test
  void oneSendersEmoteCooldownDoesNotHoldBackAnotherPlayer() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();

    fixture.submitCommand(new SendEmote(fixture.gameId(), fixture.tableId(), fixture.player1(), Emote.LAUGH));
    fixture.submitCommand(new SendEmote(fixture.gameId(), fixture.tableId(), playerAt(fixture, 2), Emote.LAUGH));
    fixture.tick();

    assertThat(events(fixture, PlayerEmoted.class)).extracting(PlayerEmoted::seatPosition).containsExactly(1, 2);
  }

  @Test
  void anEmoteFromSomeoneNotSeatedAtTheTableIsRejected() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User outsider = fixture.users().alice();

    fixture.submitCommand(new SendEmote(fixture.gameId(), fixture.tableId(), outsider, Emote.LAUGH));
    fixture.submitCommand(new SendEmote(fixture.gameId(), fixture.tableId(), fixture.player1(), null));
    fixture.tick();

    assertThat(events(fixture, PlayerEmoted.class)).isEmpty();
    assertThat(rejections(fixture, outsider)).singleElement()
        .satisfies(rejection -> assertThat(rejection.message()).contains("not seated"));
    assertThat(rejections(fixture, fixture.player1())).singleElement()
        .satisfies(rejection -> assertThat(rejection.message()).contains("Choose an emote"));
  }

  @Test
  void aThrownItemIsBroadcastToTheTableWithBothSeats() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User thrower = fixture.player1();
    User target = playerAt(fixture, 3);

    fixture.submitCommand(new ThrowItem(
        fixture.gameId(), fixture.tableId(), thrower, ThrowableItem.TOMATO, target.id()));
    fixture.tick();

    assertThat(events(fixture, ItemThrown.class)).singleElement().satisfies(event -> {
      assertThat(event.tableId()).isEqualTo(fixture.tableId());
      assertThat(event.seatPosition()).isEqualTo(1);
      assertThat(event.userId()).isEqualTo(thrower.id());
      assertThat(event.targetSeatPosition()).isEqualTo(3);
      assertThat(event.targetUserId()).isEqualTo(target.id());
      assertThat(event.item()).isEqualTo(ThrowableItem.TOMATO);
      assertThat(event.cooldownSeconds()).isEqualTo(ThrowItem.COOLDOWN_SECONDS);
      assertThat(event.sequenceNumber()).isPositive();
    });
  }

  @Test
  void theSameItemCannotBeThrownAgainDuringItsCooldownButAnotherItemCan() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User thrower = fixture.player1();
    String gameId = fixture.gameId();
    String tableId = fixture.tableId();

    fixture.submitCommand(new ThrowItem(gameId, tableId, thrower, ThrowableItem.TOMATO, playerAt(fixture, 2).id()));
    // The cooldown is per item, whoever it is thrown at.
    fixture.submitCommand(new ThrowItem(gameId, tableId, thrower, ThrowableItem.TOMATO, playerAt(fixture, 3).id()));
    fixture.submitCommand(new ThrowItem(gameId, tableId, thrower, ThrowableItem.FISH, playerAt(fixture, 3).id()));
    // Another player's tomato is not held back by this player's cooldown.
    fixture.submitCommand(new ThrowItem(gameId, tableId, playerAt(fixture, 2), ThrowableItem.TOMATO, thrower.id()));
    fixture.tick();

    assertThat(events(fixture, ItemThrown.class))
        .extracting(ItemThrown::seatPosition, ItemThrown::item, ItemThrown::targetSeatPosition)
        .containsExactly(
            org.assertj.core.groups.Tuple.tuple(1, ThrowableItem.TOMATO, 2),
            org.assertj.core.groups.Tuple.tuple(1, ThrowableItem.FISH, 3),
            org.assertj.core.groups.Tuple.tuple(2, ThrowableItem.TOMATO, 1));
    assertThat(rejections(fixture, thrower)).singleElement()
        .satisfies(rejection -> assertThat(rejection.message()).contains("You can throw that again in"));
  }

  @Test
  void aThrowWithABadThrowerTargetOrItemIsRejected() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User thrower = fixture.player1();
    User outsider = fixture.users().alice();
    String gameId = fixture.gameId();
    String tableId = fixture.tableId();

    fixture.submitCommand(new ThrowItem(gameId, tableId, outsider, ThrowableItem.TOMATO, thrower.id()));
    fixture.submitCommand(new ThrowItem(gameId, tableId, thrower, ThrowableItem.TOMATO, thrower.id()));
    fixture.submitCommand(new ThrowItem(gameId, tableId, thrower, ThrowableItem.TOMATO, outsider.id()));
    fixture.submitCommand(new ThrowItem(gameId, tableId, thrower, ThrowableItem.TOMATO, null));
    fixture.submitCommand(new ThrowItem(gameId, tableId, thrower, null, playerAt(fixture, 2).id()));
    fixture.tick();

    assertThat(events(fixture, ItemThrown.class)).isEmpty();
    assertThat(rejections(fixture, outsider)).singleElement()
        .satisfies(rejection -> assertThat(rejection.message()).contains("You are not seated"));
    assertThat(rejections(fixture, thrower)).extracting(UserMessage::message).satisfiesExactly(
        message -> assertThat(message).contains("at yourself"),
        message -> assertThat(message).contains("That player is not seated"),
        message -> assertThat(message).contains("That player is not seated"),
        message -> assertThat(message).contains("Choose something to throw"));
  }

  @Test
  void aRejectedThrowDoesNotStartACooldown() {
    GameManagerTestFixture fixture = GameManagerTestFixture.singleTableMidHand();
    User thrower = fixture.player1();

    fixture.submitCommand(new ThrowItem(
        fixture.gameId(), fixture.tableId(), thrower, ThrowableItem.ROSE, "nobody"));
    fixture.submitCommand(new ThrowItem(
        fixture.gameId(), fixture.tableId(), thrower, ThrowableItem.ROSE, playerAt(fixture, 2).id()));
    fixture.tick();

    assertThat(events(fixture, ItemThrown.class)).singleElement()
        .satisfies(event -> assertThat(event.item()).isEqualTo(ThrowableItem.ROSE));
  }

  private static User playerAt(GameManagerTestFixture fixture, int position) {
    return fixture.seatAt(position).player().user();
  }

  private static <E extends PokerEvent> List<E> events(GameManagerTestFixture fixture, Class<E> type) {
    return fixture.savedEvents().stream().filter(type::isInstance).map(type::cast).toList();
  }

  private static List<UserMessage> rejections(GameManagerTestFixture fixture, User user) {
    return fixture.savedEvents().stream()
        .filter(UserMessage.class::isInstance)
        .map(UserMessage.class::cast)
        .filter(message -> message.userId().equals(user.id()))
        .toList();
  }
}
