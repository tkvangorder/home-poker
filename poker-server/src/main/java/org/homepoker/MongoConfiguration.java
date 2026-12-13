package org.homepoker;

import org.homepoker.model.user.User;
import org.homepoker.recording.RecordedEvent;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.ContextRefreshedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.config.EnableMongoAuditing;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.index.Index;
import org.springframework.data.mongodb.core.index.IndexOperations;
import org.springframework.data.mongodb.core.index.IndexOptions;

import java.time.Duration;

@Configuration
@EnableMongoAuditing
public class MongoConfiguration {

  private static final String RECORDING_EXPIRY_INDEX = "recordedEvents_expiry_idx";

  private final MongoTemplate mongoTemplate;
  private final Duration recordingRetention;

  public MongoConfiguration(MongoTemplate mongoTemplate,
      @Value("${poker.recording.retention:90d}") Duration recordingRetention) {
    this.mongoTemplate = mongoTemplate;
    this.recordingRetention = recordingRetention;
  }

  @EventListener(ContextRefreshedEvent.class)
  public void setupIndexes() {
    mongoTemplate.indexOps(User.class)
        .createIndex(new Index().on("email", Sort.Direction.ASC).unique());

    // Primary index for hand-scoped replay queries.
    mongoTemplate.indexOps(RecordedEvent.class)
        .createIndex(new Index()
            .on("gameId", Sort.Direction.ASC)
            .on("tableId", Sort.Direction.ASC)
            .on("handNumber", Sort.Direction.ASC)
            .on("sequenceNumber", Sort.Direction.ASC)
            .named("recordedEvents_replay_idx"));

    // Secondary index for whole-game queries (no v1 endpoint, but trivial to add later).
    mongoTemplate.indexOps(RecordedEvent.class)
        .createIndex(new Index()
            .on("gameId", Sort.Direction.ASC)
            .on("recordedAt", Sort.Direction.ASC)
            .named("recordedEvents_game_time_idx"));

    expireRecordings();
  }

  /**
   * MongoDB deletes each recorded event once it is older than the retention period. An index
   * cannot be created again with a different period, so an existing one is altered.
   */
  private void expireRecordings() {
    IndexOperations indexes = mongoTemplate.indexOps(RecordedEvent.class);
    boolean exists = indexes.getIndexInfo().stream().anyMatch(index -> index.getName().equals(RECORDING_EXPIRY_INDEX));
    if (exists) {
      indexes.alterIndex(RECORDING_EXPIRY_INDEX, IndexOptions.expireAfter(recordingRetention));
    } else {
      indexes.createIndex(new Index()
          .on("recordedAt", Sort.Direction.ASC)
          .expire(recordingRetention)
          .named(RECORDING_EXPIRY_INDEX));
    }
  }
}
