package org.homepoker.rest;

import org.homepoker.model.Message;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;

import static org.assertj.core.api.Assertions.assertThat;

class RestExceptionHandlerTest {

  @Test
  void anUnexpectedErrorDoesNotDescribeItself() {
    ResponseEntity<Message> response = new RestExceptionHandler()
        .handleException(new IllegalStateException("mongodb://user:secret@db:27017 refused"));

    assertThat(response.getStatusCode().value()).isEqualTo(500);
    assertThat(response.getBody()).isEqualTo(Message.error("An unexpected error occurred."));
  }
}
