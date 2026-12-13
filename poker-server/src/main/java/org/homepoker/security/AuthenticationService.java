package org.homepoker.security;

import org.homepoker.PokerProperties;
import org.homepoker.lib.exception.SecurityException;
import org.homepoker.model.user.RegisterUserRequest;
import org.homepoker.model.user.User;
import org.homepoker.model.user.UserLogin;
import org.homepoker.user.UserManager;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.stereotype.Service;

/**
 * This service handles login and registration of users.
 */
@Service
public class AuthenticationService {

  private final UserManager userManager;
  private final PokerProperties.Security securityProperties;
  private final AuthenticationManager authenticationManager;
  private final JwtTokenService jwtTokenService;
  private final AuthenticationRateLimiter rateLimiter;

  public AuthenticationService(UserManager userManager, PokerProperties properties, AuthenticationManager authenticationManager, JwtTokenService jwtTokenService,
      AuthenticationRateLimiter rateLimiter) {
    this.userManager = userManager;
    this.securityProperties = properties.security();
    this.authenticationManager = authenticationManager;
    this.jwtTokenService = jwtTokenService;
    this.rateLimiter = rateLimiter;
  }

  /**
   * @param userLogin     The login ID and password.
   * @param clientAddress The address the request came from, for rate limiting.
   */
  public AuthenticationResponse login(UserLogin userLogin, String clientAddress) {
    rateLimiter.beforeLogin(clientAddress, userLogin.loginId());
    // Login is implemented via Spring Security's authentication manager.
    authenticationManager.authenticate(new UsernamePasswordAuthenticationToken(userLogin.loginId(), userLogin.password()));
    rateLimiter.loginSucceeded(userLogin.loginId());
    User user = userManager.getUser(userLogin.loginId());
    // If we get here, we have successfully authenticated and generate a new token for the user.
    return new AuthenticationResponse(jwtTokenService.generateToken(user), user);
  }

  /**
   * This method registers a new user if the server passcode matches that of the configured passcode.
   *
   * @param userRequest The user to register
   * @param clientAddress The address the request came from, for rate limiting.
   * @return The authentication response that included a new token to represent the user.
   */
  public AuthenticationResponse registerUser(RegisterUserRequest userRequest, String clientAddress) {
    rateLimiter.beforeRegistration(clientAddress);
    if (!securityProperties.passcode().equals(userRequest.serverPasscode())) {
      throw new SecurityException("Access Denied");
    }
    User user = userManager.registerUser(User.builder()
        .id(userRequest.loginId())
        .password(userRequest.password())
        .name(userRequest.name())
        .alias(userRequest.alias())
        .phone(userRequest.phone())
        .email(userRequest.email())
        .build()
    );
    return new AuthenticationResponse(jwtTokenService.generateToken(user), user);
  }

}
