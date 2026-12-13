package org.homepoker.lib.exception;

/**
 * Thrown when a caller has used up an allowance and should try again later.
 */
public class TooManyRequestsException extends RuntimeException {

  public TooManyRequestsException(String message) {
    super(message);
  }
}
