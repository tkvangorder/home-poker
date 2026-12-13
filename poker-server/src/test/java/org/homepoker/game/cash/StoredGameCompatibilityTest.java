package org.homepoker.game.cash;

import org.bson.Document;
import org.bson.types.ObjectId;
import org.homepoker.model.game.Player;
import org.homepoker.model.game.PlayerStatus;
import org.homepoker.model.game.cash.CashGame;
import org.homepoker.model.game.cash.CashGameDetails;
import org.homepoker.model.user.User;
import org.homepoker.test.BaseIntegrationTest;
import org.homepoker.test.TestDataHelper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.mongodb.core.MongoTemplate;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Games stored by an older version of the server must still load. A field added to a stored
 * model is missing from the documents written before it existed, and a server that cannot
 * read its stored games does not start.
 */
class StoredGameCompatibilityTest extends BaseIntegrationTest {

  @Autowired
  CashGameService cashGameService;

  @Autowired
  MongoTemplate mongoTemplate;

  @Test
  void aPlayerStoredBeforeAwayTimeoutsExistedLoadsWithZero() {
    User user = createUser(TestDataHelper.fred());
    CashGameDetails details = cashGameService.createGame(TestDataHelper.cashGameDetails("Old Stored Game", user));
    try {
      // Rewrite the stored players the way the older server wrote them: no awayTimeouts,
      // in the game's player map and in a seat's copy of the player.
      String collection = mongoTemplate.getCollectionName(CashGame.class);
      Object id = ObjectId.isValid(details.id()) ? new ObjectId(details.id()) : details.id();
      Document stored = mongoTemplate.getCollection(collection).find(new Document("_id", id)).first();
      assertThat(stored).isNotNull();
      Document players = stored.get("players", Document.class);
      assertThat(players.keySet()).contains(user.id());
      for (String userId : players.keySet()) {
        Document player = players.get(userId, Document.class);
        assertThat(player).as("the field is stored today").containsKey("awayTimeouts");
        player.remove("awayTimeouts");
      }
      mongoTemplate.getCollection(collection).replaceOne(new Document("_id", id), stored);

      CashGame game = cashGameRepository.findById(details.id()).orElseThrow();

      Player player = game.players().get(user.id());
      assertThat(player.awayTimeouts()).isZero();
      assertThat(player.status()).isEqualTo(PlayerStatus.AWAY);
    } finally {
      cashGameRepository.deleteById(details.id());
    }
  }
}
