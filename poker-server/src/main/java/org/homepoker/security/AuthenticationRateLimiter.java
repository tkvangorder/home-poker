package org.homepoker.security;

import org.homepoker.lib.exception.TooManyRequestsException;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

import java.net.Inet6Address;
import java.net.InetAddress;
import java.time.Duration;
import java.util.Arrays;

/**
 * Slows down guessing of passwords and of the registration passcode. These are the only
 * endpoints that do work for someone who is not signed in, and checking a password is
 * deliberately expensive, so the limits are applied before any of that work.
 * <p>
 * The limits allow for several players behind one home address.
 */
@Component
public class AuthenticationRateLimiter {

  static final int LOGINS_PER_ADDRESS = 20;
  static final int FAILED_LOGINS_PER_ACCOUNT = 10;
  static final int REGISTRATIONS_PER_ADDRESS = 10;

  private final RateLimiter loginsByAddress = new RateLimiter(LOGINS_PER_ADDRESS, Duration.ofSeconds(3));
  private final RateLimiter loginsByAccount = new RateLimiter(FAILED_LOGINS_PER_ACCOUNT, Duration.ofSeconds(30));
  private final RateLimiter registrationsByAddress = new RateLimiter(REGISTRATIONS_PER_ADDRESS, Duration.ofMinutes(6));

  /** Call before checking a password. */
  public void beforeLogin(String address, @Nullable String loginId) {
    if (!loginsByAddress.tryAcquire(addressKey(address)) || !loginsByAccount.tryAcquire(String.valueOf(loginId))) {
      throw new TooManyRequestsException("Too many login attempts. Please wait a minute and try again.");
    }
  }

  /** Call after a correct password, so that only failures count against an account. */
  public void loginSucceeded(String loginId) {
    loginsByAccount.reset(loginId);
  }

  /** Call before checking the registration passcode. */
  public void beforeRegistration(String address) {
    if (!registrationsByAddress.tryAcquire(addressKey(address))) {
      throw new TooManyRequestsException("Too many registration attempts. Please try again later.");
    }
  }

  /**
   * One IPv6 customer normally has a whole /64 network to pick addresses from, so those
   * addresses share an allowance.
   */
  static String addressKey(String address) {
    try {
      if (InetAddress.ofLiteral(address) instanceof Inet6Address ipv6) {
        return Arrays.toString(Arrays.copyOf(ipv6.getAddress(), 8));
      }
    } catch (IllegalArgumentException e) {
      // Not an address literal; use it as it is.
    }
    return address;
  }
}
