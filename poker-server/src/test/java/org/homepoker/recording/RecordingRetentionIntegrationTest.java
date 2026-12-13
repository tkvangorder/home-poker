package org.homepoker.recording;

import org.homepoker.MongoConfiguration;
import org.homepoker.test.BaseIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.index.IndexInfo;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

class RecordingRetentionIntegrationTest extends BaseIntegrationTest {

  @Autowired MongoTemplate mongoTemplate;

  @Test
  void recordingsExpireAndTheRetentionPeriodCanBeChanged() {
    assertThat(retention()).isEqualTo(Duration.ofDays(90));

    try {
      new MongoConfiguration(mongoTemplate, Duration.ofDays(7)).setupIndexes();
      assertThat(retention()).isEqualTo(Duration.ofDays(7));
    } finally {
      new MongoConfiguration(mongoTemplate, Duration.ofDays(90)).setupIndexes();
    }
  }

  private Duration retention() {
    return mongoTemplate.indexOps(RecordedEvent.class).getIndexInfo().stream()
        .filter(index -> index.getName().equals("recordedEvents_expiry_idx"))
        .findFirst()
        .flatMap(IndexInfo::getExpireAfter)
        .orElseThrow();
  }
}
