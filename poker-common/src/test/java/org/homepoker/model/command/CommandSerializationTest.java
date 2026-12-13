package org.homepoker.model.command;

import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import org.homepoker.lib.util.JsonUtils;
import org.homepoker.test.TestUtils;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

public class CommandSerializationTest {

  private static final ObjectMapper objectMapper = JsonMapper.builder()
			.addModule(GameCommand.gameCommandsModule())
      .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
      .build();

  @Test
  void testCommandSerialization() {
    JoinGame joinGame = new JoinGame("gameId", TestUtils.testUser());
    String json = JsonUtils.toJson(joinGame, objectMapper);
    GameCommand deserialized = JsonUtils.jsonToObject(json, GameCommand.class, objectMapper);
    assertThat(deserialized).isInstanceOf(JoinGame.class);
    assert deserialized != null;
    assertThat(deserialized.commandId()).isEqualTo("join-game");
    assertThat(deserialized.gameId()).isEqualTo("gameId");
    assertThat(deserialized.user()).isNull();
  }

  @Test
  void testGiveUpSeatSerialization() {
    GiveUpSeat command = new GiveUpSeat("gameId", TestUtils.testUser());
    String json = JsonUtils.toJson(command, objectMapper);
    assertThat(json).contains("\"commandId\":\"give-up-seat\"").doesNotContain("user");
    GameCommand deserialized = JsonUtils.jsonToObject(json, GameCommand.class, objectMapper);
    assertThat(deserialized).isInstanceOf(GiveUpSeat.class);
    assert deserialized != null;
    assertThat(deserialized.commandId()).isEqualTo("give-up-seat");
    assertThat(deserialized.gameId()).isEqualTo("gameId");
    assertThat(deserialized.user()).isNull();
  }

  @Test
  void testSendChatMessageSerialization() {
    SendChatMessage command = new SendChatMessage("gameId", TestUtils.testUser(), "nice hand");
    String json = JsonUtils.toJson(command, objectMapper);
    assertThat(json).contains("\"commandId\":\"send-chat-message\"").doesNotContain("user");
    GameCommand deserialized = JsonUtils.jsonToObject(json, GameCommand.class, objectMapper);
    assertThat(deserialized).isInstanceOf(SendChatMessage.class);
    assert deserialized != null;
    assertThat(deserialized.commandId()).isEqualTo("send-chat-message");
    assertThat(deserialized.gameId()).isEqualTo("gameId");
    assertThat(((SendChatMessage) deserialized).message()).isEqualTo("nice hand");
    assertThat(deserialized.user()).isNull();
  }

  @Test
  void testGetGameStateSerialization() {
    GetGameState command = new GetGameState("gameId", TestUtils.testUser());
    String json = JsonUtils.toJson(command, objectMapper);
    GameCommand deserialized = JsonUtils.jsonToObject(json, GameCommand.class, objectMapper);
    assertThat(deserialized).isInstanceOf(GetGameState.class);
    assert deserialized != null;
    assertThat(deserialized.commandId()).isEqualTo("get-game-state");
    assertThat(deserialized.gameId()).isEqualTo("gameId");
    assertThat(deserialized.user()).isNull();
  }

  @Test
  void testGetProfilePicturesSerialization() {
    GetProfilePictures command = new GetProfilePictures("gameId", TestUtils.testUser());
    String json = JsonUtils.toJson(command, objectMapper);
    GameCommand deserialized = JsonUtils.jsonToObject(json, GameCommand.class, objectMapper);
    assertThat(deserialized).isInstanceOf(GetProfilePictures.class);
    assert deserialized != null;
    assertThat(deserialized.commandId()).isEqualTo("get-profile-pictures");
    assertThat(deserialized.gameId()).isEqualTo("gameId");
    assertThat(deserialized.user()).isNull();
  }

  @Test
  void testGetTableStateSerialization() {
    GetTableState command = new GetTableState("gameId", "tableId", TestUtils.testUser());
    String json = JsonUtils.toJson(command, objectMapper);
    GameCommand deserialized = JsonUtils.jsonToObject(json, GameCommand.class, objectMapper);
    assertThat(deserialized).isInstanceOf(GetTableState.class);
    assert deserialized != null;
    assertThat(deserialized.commandId()).isEqualTo("get-table-state");
    assertThat(deserialized.gameId()).isEqualTo("gameId");
    assertThat(((GetTableState) deserialized).tableId()).isEqualTo("tableId");
    assertThat(deserialized.user()).isNull();
  }

  @Test
  void testShowCardsSerialization() {
    ShowCards command = new ShowCards("gameId", "tableId", TestUtils.testUser(), java.util.List.of(1));
    String json = JsonUtils.toJson(command, objectMapper);
    assertThat(json).contains("\"commandId\":\"show-cards\"").contains("\"cardIndexes\":[1]").doesNotContain("user");
    GameCommand deserialized = JsonUtils.jsonToObject(json, GameCommand.class, objectMapper);
    assertThat(deserialized).isInstanceOf(ShowCards.class);
    assert deserialized != null;
    assertThat(((ShowCards) deserialized).cardIndexes()).containsExactly(1);
    assertThat(deserialized.user()).isNull();

    // A client that names no cards shows the whole hand.
    GameCommand whole = JsonUtils.jsonToObject(
        "{\"commandId\":\"show-cards\",\"gameId\":\"g\",\"tableId\":\"t\"}", GameCommand.class, objectMapper);
    assertThat(whole).isInstanceOf(ShowCards.class);
    assert whole != null;
    assertThat(((ShowCards) whole).cardIndexes()).isNull();
  }
}
