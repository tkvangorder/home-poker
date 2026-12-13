package org.homepoker.recording;

import org.homepoker.MongoConfiguration;
import org.homepoker.PokerProperties;
import org.homepoker.test.BaseIntegrationTest;
import org.homepoker.test.TestUtils;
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
      setUpIndexesWithRetention(Duration.ofDays(7));
      assertThat(retention()).isEqualTo(Duration.ofDays(7));
    } finally {
      setUpIndexesWithRetention(Duration.ofDays(90));
    }
  }

  private void setUpIndexesWithRetention(Duration retention) {
    new MongoConfiguration(mongoTemplate, TestUtils.pokerProperties("admin")
        .withRecording(new PokerProperties.Recording(retention, 10_000))).setupIndexes();
  }

  private Duration retention() {
    return mongoTemplate.indexOps(RecordedEvent.class).getIndexInfo().stream()
        .filter(index -> index.getName().equals("recordedEvents_expiry_idx"))
        .findFirst()
        .flatMap(IndexInfo::getExpireAfter)
        .orElseThrow();
  }
}
