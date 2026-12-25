package org.homepoker.recording;

import org.homepoker.model.event.user.GameSnapshot;
import org.homepoker.model.event.user.PlayerContact;
import org.homepoker.model.game.GameStatus;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

/** An admin's game snapshot carries contact details; its recording must not. */
class EventRecorderContactDetailsTest {

  @Test
  void contactDetailsAreNotRecorded() {
    EventRecorderService service = mock(EventRecorderService.class);
    GameSnapshot snapshot = new GameSnapshot(Instant.now(), "admin", "game", "Friday", GameStatus.ACTIVE,
        Instant.now(), 25, 50, List.of(), List.of(), 1L, Map.of(),
        Map.of("fred", new PlayerContact("fred@example.com", "555")));

    new EventRecorder(service).onEvent(snapshot);

    ArgumentCaptor<PendingRecording> recorded = ArgumentCaptor.forClass(PendingRecording.class);
    verify(service).offer(recorded.capture());
    assertThat(recorded.getValue().event()).isEqualTo(snapshot.withoutContacts());
  }
}
