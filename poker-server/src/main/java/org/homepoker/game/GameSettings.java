package org.homepoker.game;

import lombok.Builder;

/**
 * This class represents the settings for a game.
 *
 * @param isTwoBoardGame Determines if the game has two community boards
 * @param numberOfSeats The number of seats at the table
 * @param saveIntervalSeconds The interval at which the game state is saved
 * @param seatingTimeSeconds The number of seconds (prior to the start of the game) that players can join the game
 * @param actionTimeSeconds The number of seconds that players have to make an action when it is their turn
 * @param awayActionTimeSeconds The shorter time to act given to a player who is marked away (their timer ran out earlier)
 * @param awayTimeoutLimit After this many timeouts in a row while away, a player is acted for as soon as the action reaches them, with no timer: checked if the check is free, folded otherwise
 * @param showdownRevealMilliseconds At a showdown, the pause before each hand is turned face up and before the pots are awarded. 0 runs the whole showdown in one tick.
 * @param reviewHandTimeSeconds The number of seconds that players have to review hand results (and show their cards)
 * @param showCardsReviewSeconds When a player shows cards by choice during the review, the review lasts at least this many more seconds, so the table can read them and answer with their own
 * @param predealTimeSeconds The number of seconds a table holds the next deal for busted players to rebuy before they lose their seats
 * @param disconnectGraceSeconds Seconds a player can be disconnected before being auto-removed from the game
 */
@Builder(toBuilder = true)
public record GameSettings(
    boolean isTwoBoardGame,
    int numberOfSeats,
    int saveIntervalSeconds,
    int seatingTimeSeconds,
    int actionTimeSeconds,
    int awayActionTimeSeconds,
    int awayTimeoutLimit,
    int showdownRevealMilliseconds,
    int reviewHandTimeSeconds,
    int showCardsReviewSeconds,
    int predealTimeSeconds,
    int tableMergeGraceSeconds,
    int disconnectGraceSeconds,
    boolean allowPostToPlay,
    boolean requireMissedBlindPost
) {

  public final static GameSettings TEXAS_HOLDEM_SETTINGS = GameSettings.builder()
      .isTwoBoardGame(false)
      .numberOfSeats(9)
      .saveIntervalSeconds(5)
      .seatingTimeSeconds(60)
      .actionTimeSeconds(30)
      .awayActionTimeSeconds(5)
      .awayTimeoutLimit(2)
      .showdownRevealMilliseconds(1500)
      .reviewHandTimeSeconds(12)
      .showCardsReviewSeconds(6)
      .predealTimeSeconds(30)
      .tableMergeGraceSeconds(60)
      .disconnectGraceSeconds(120)
      .allowPostToPlay(true)
      .requireMissedBlindPost(false)
      .build();

}
