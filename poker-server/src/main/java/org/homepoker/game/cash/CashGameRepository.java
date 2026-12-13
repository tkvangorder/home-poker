package org.homepoker.game.cash;

import org.homepoker.model.game.GameStatus;
import org.homepoker.model.game.cash.CashGame;
import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.stereotype.Repository;

/**
 * A repository for persisting and retrieving games.
 *
 * @author tyler.vangorder
 */
@Repository
public interface CashGameRepository extends MongoRepository<CashGame, String> {

  long countByOwner_IdAndStatusNot(String ownerId, GameStatus status);
}
