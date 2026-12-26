package org.homepoker.model.game;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.*;
import lombok.experimental.Accessors;
import org.homepoker.model.poker.Card;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * A table represents the state of a poker table at a given point in time.
 */
@Data
@Builder(toBuilder = true)
@Accessors(fluent = true)
public final class Table {
  @JsonProperty
  private final String id;
  @With
  @JsonProperty
  private List<Seat> seats;
  @JsonProperty
  private Status status;
  @JsonProperty
  private HandPhase handPhase;
  @Nullable
  @JsonProperty
  private Integer dealerPosition;

  @Nullable
  @JsonProperty
  private Integer actionPosition;
  @Nullable
  @JsonProperty
  private Integer smallBlindPosition;
  @Nullable
  @JsonProperty
  private Integer bigBlindPosition;
  @JsonProperty
  @Nullable
  private Integer lastRaiserPosition;
  @JsonProperty
  private int currentBet;
  @JsonProperty
  private int minimumRaise;
  @JsonProperty
  private int handNumber;
  @Nullable
  @JsonProperty
  private Instant phaseStartedAt;
  @Nullable
  @JsonProperty
  private Instant actionDeadline;
  /**
   * While the table holds the next deal for busted players to rebuy ({@link HandPhase#PREDEAL}),
   * the moment that wait ends and players still without chips lose their seats. {@code null}
   * otherwise.
   */
  @Nullable
  @JsonProperty
  private Instant rebuyDeadline;
  @JsonProperty
  private List<Card> communityCards;
  @JsonProperty
  private List<Pot> pots;


  public int numberOfPlayers() {
    return (int) seats.stream().filter(seat -> seat.status() != Seat.Status.EMPTY).count();
  }

  /**
   * Returns the seat at the given 1-indexed position. Seat positions are in the range
   * {@code [1, numberOfSeats]}, which is the API-facing seat numbering used in events
   * and client payloads.
   */
  public Seat seatAt(int position) {
    return seats.get(position - 1);
  }

  /** Total number of seats at the table (the maximum seat position). */
  public int numberOfSeats() {
    return seats.size();
  }

  /**
   * A pot represents the collection of chips that are in play for a given hand, along with the seat (positions) that
   * are eligible to win the pot.
   *
   * @param amount        The total amount of chips in the pot.
   * @param seatPositions The positions of the seats that are eligible to win the pot.
   */
  public record Pot(int amount, List<Integer> seatPositions) {
  }


  public enum Status {
    PAUSE_AFTER_HAND,
    PAUSED,
    PLAYING
  }

  @SuppressWarnings({"unused", "FieldMayBeFinal"})
	public static class TableBuilder {
    private Status status = Status.PAUSED;
    private HandPhase handPhase = HandPhase.WAITING_FOR_PLAYERS;
    private List<Card> communityCards = new ArrayList<>();
    private List<Pot> pots = new ArrayList<>();

    public TableBuilder emptySeats(int numberOfSeats) {
      this.seats = new ArrayList<>(numberOfSeats);
      for (int i = 0; i < numberOfSeats; i++) {
        this.seats.add(Seat.builder().build());
      }
      return this;
    }
  }
}
