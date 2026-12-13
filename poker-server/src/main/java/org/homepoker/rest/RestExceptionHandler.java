package org.homepoker.rest;

import lombok.extern.slf4j.Slf4j;
import org.homepoker.lib.exception.ResourceNotFound;
import org.homepoker.lib.exception.SecurityException;
import org.homepoker.lib.exception.TooManyRequestsException;
import org.homepoker.lib.exception.ValidationException;
import org.homepoker.model.Message;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@Slf4j
@RestControllerAdvice
public class RestExceptionHandler {

  @ExceptionHandler(ResourceNotFound.class)
  @ResponseBody
  @ResponseStatus(HttpStatus.NOT_FOUND)
  public Message handleException(ResourceNotFound e) {
    return Message.error(e.getMessage());
  }

  /**
   * Spring's own not-found for unmapped static resources; the app's ResourceNotFound handler above covers domain lookups.
   */
  @ExceptionHandler(NoResourceFoundException.class)
  @ResponseBody
  @ResponseStatus(HttpStatus.NOT_FOUND)
  public Message handleException(NoResourceFoundException e) {
    return Message.error("Not found");
  }

  @ExceptionHandler(IllegalArgumentException.class)
  @ResponseBody
  @ResponseStatus(HttpStatus.BAD_REQUEST)
  public Message handleException(IllegalArgumentException e) {
    return Message.error(e.getMessage());
  }

  @ExceptionHandler(ValidationException.class)
  @ResponseBody
  @ResponseStatus(HttpStatus.BAD_REQUEST)
  public Message handleException(ValidationException e) {
    return Message.error(e.getMessage());
  }

  @ExceptionHandler(AuthenticationException.class)
  @ResponseBody
  @ResponseStatus(HttpStatus.UNAUTHORIZED)
  public Message handleException(AuthenticationException e) {
    return Message.error(e.getMessage());
  }

  @ExceptionHandler(SecurityException.class)
  @ResponseBody
  @ResponseStatus(HttpStatus.FORBIDDEN)
  public Message handleException(SecurityException e) {
    return Message.error(e.getMessage());
  }

  /**
   * Spring Security throws {@link AccessDeniedException} (or its subclass
   * {@code AuthorizationDeniedException}) when {@code @PreAuthorize} fails. Map to 403.
   * Without this, the catch-all {@code Exception} handler below would return 500.
   */
  @ExceptionHandler(AccessDeniedException.class)
  @ResponseBody
  @ResponseStatus(HttpStatus.FORBIDDEN)
  public Message handleException(AccessDeniedException e) {
    return Message.error(e.getMessage());
  }

  @ExceptionHandler(TooManyRequestsException.class)
  @ResponseBody
  @ResponseStatus(HttpStatus.TOO_MANY_REQUESTS)
  public Message handleException(TooManyRequestsException e) {
    return Message.error(e.getMessage());
  }

  @ExceptionHandler(HttpMessageNotReadableException.class)
  @ResponseBody
  @ResponseStatus(HttpStatus.BAD_REQUEST)
  public Message handleException(HttpMessageNotReadableException e) {
    return Message.error("The request body could not be read.");
  }

  /**
   * Everything else. The message of an unexpected exception can describe the server's insides, so it goes to the log
   * and never to the caller. Spring's own exceptions for a bad request (wrong method, missing parameter, upload too
   * large) know their status; those are the caller's mistake and are not logged as errors.
   */
  @ExceptionHandler(Exception.class)
  public ResponseEntity<Message> handleException(Exception e) {
    if (e instanceof ErrorResponse response && response.getStatusCode().is4xxClientError()) {
      HttpStatusCode status = response.getStatusCode();
      HttpStatus known = HttpStatus.resolve(status.value());
      return ResponseEntity.status(status).headers(response.getHeaders())
          .body(Message.error(known == null ? "Bad Request" : known.getReasonPhrase()));
    }
    log.error("Unexpected error handling a request", e);
    return ResponseEntity.internalServerError().body(Message.error("An unexpected error occurred."));
  }
}
