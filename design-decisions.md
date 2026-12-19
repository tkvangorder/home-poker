# Design Decisions

The lasting design decisions behind features built so far: the *what* and the *why*. The game and table state machines are covered separately in [`cash-game-state-management.md`](cash-game-state-management.md). The wire format for every command and event is in [`command-event-spec.md`](poker-server/src/main/resources/static/command-event-spec.md).

This document was distilled from the original per-feature specs and plans (removed from `docs/superpowers/`; see git history) and checked against the code as of 2026-09. Where the code differs from the original spec, the code wins and this document describes the code.

---

## Server

### Event sequence numbers

**Problem:** clients had no way to detect a dropped event, so one lost message left them with corrupt state until the next snapshot.

- Every `GameEvent` carries `long sequenceNumber` and a `withSequenceNumber(long)` wither. Emitters construct events with `0`.
- **Events are stamped at fan-out** (`GameManager.stampEvent()`), not at construction. That way every listener sees the same number, and ordering is deterministic even when several commands emit in one tick.
- **Streams:** one game stream (`GameManager.gameStreamSeq`) and one stream per table (`TableManager.tableStreamSeq`). Both start at 1.
- **Type-check order in the stamping switch:** `UserEvent` → not stamped; `TableEvent` → table seq; `GameEvent` → game seq; plain `PokerEvent` (e.g. `SystemError`) → not stamped. `UserEvent` is checked first on purpose. `HoleCardsDealt` is both a `TableEvent` and a `UserEvent`, and stamping it would create false gaps for every other player.
- **Snapshots carry resume points:** `GameSnapshot.gameStreamSeq` + `tableStreamSeqs`, and `TableSnapshot.streamSeq`.
- **Recovery is snapshot-only.** Counters live in memory and reset on server restart. There is no replay by sequence range. The client-side gap rule is documented in `command-event-spec.md` ("Sequence Numbers & Gap Detection").

**Open follow-up (client):** the Angular client does not yet track sequence numbers or detect gaps. The intended design:
- Drop events until a snapshot baseline arrives. The snapshot is the source of truth at its resume point, so there is nothing to buffer.
- A table-stream gap wipes and re-fetches only that table.
- Presence starts as unknown, because snapshots don't carry it.

### Critical events: blinds and presence

- **`BlindPosted`** (TableEvent) is emitted from `TexasHoldemTableManager.postBlind()`.
  - All-in on a blind is expressed as `amountPosted` less than the blind; there is no separate event.
  - `BlindType` is SMALL/BIG, meant to be extended later (ANTE, STRADDLE, DEAD_BLIND).
  - Emission order at hand start: `BlindPosted(SMALL)` → `BlindPosted(BIG)` → `HandStarted` → `HoleCardsDealt` → `HandPhaseChanged` → `ActionOnPlayer`.
- **`PlayerDisconnected` / `PlayerReconnected`** (GameEvent).
  - A user may have several sockets, so `GameManager.activeListenerCounts` ref-counts listeners per user. Events fire only on 1→0 and 0→1 transitions.
  - Connect/disconnect is submitted as the internal commands `PlayerConnectedCommand` / `PlayerDisconnectedCommand` on the MPSC queue, so presence changes are serialized with player actions.

### Disconnect grace-period eviction

- `Player.disconnectedAt` is stamped on the 1→0 transition and cleared on 0→1. It is `@JsonIgnore`: never persisted or sent to clients.
- `GameManager.sweepDisconnectedPlayers()` runs each tick, only while the game is ACTIVE or BALANCING. It evicts players disconnected longer than `GameSettings.disconnectGraceSeconds` (120s, a code constant).
  - It runs **after** commands, so an explicit `LeaveGame` in the same tick wins.
  - It runs **before** `transitionGame`, so rebalancing sees the post-eviction seating.
- **Eviction reuses `removePlayerFromGame()`**, the same path as `LeaveGame`, so the two cannot drift.
  - A player in a hand is marked OUT and keeps the seat until the hand ends.
  - Otherwise the seat is vacated immediately.
  - A `GameMessage` is emitted, and `PlayerLeft` when the seat is freed; there is no dedicated "evicted" event.
- **The timer is in-memory only.** The `GameManager` constructor clears every `disconnectedAt` on load, since listener ref counts aren't persisted either, so everyone gets a fresh window after a restart.
- **`refreshDisconnectGraceTimestamps()`** resets pending stamps when the game enters ACTIVE (start or resume). Otherwise time spent while the sweep was off would evict someone on the very first tick.
- **No `Clock` abstraction.** Tests set `disconnectedAt` in the past (`DisconnectGraceEvictionTest`).

### Players the table does not wait for

Nobody at the table should sit through a full action timer for someone who is not there.

- **Leaving folds on your turn, not before.** `LeaveGame` (and disconnect eviction) marks the player OUT. The table folds an OUT player's hand when the action reaches them, at once if it is already on them. Folding out of turn would give the players still to act information they should not have.
- **A timeout marks the player away.** The first time the action timer runs out, `Player.status` becomes AWAY (`PlayerAwayChanged`). An away player is still dealt in and still posts blinds, but gets `awayActionTimeSeconds` (5s) instead of `actionTimeSeconds` (30s). A timeout still checks when the check is free.
- **Two more timeouts (three in all) and there is no timer.** `Player.awayTimeouts` counts timeouts in a row while away. At `awayTimeoutLimit` (2) the table acts for the player the moment the action reaches them: a check when it is free, a fold when they would have to put chips in. (A player who has left is always folded.) Both values are code constants in `GameSettings`.
- **One place decides.** `TexasHoldemTableManager.actForAbsentPlayerOnAction()` runs whenever the action moves and at the top of every betting tick. It never folds the last live hand: that player wins the pot.
- **Coming back takes an act of the player**: an action, an intent, a buy-in or `ImBack` (the client's "I'm back" button). A reconnect alone does not count, since a browser tab can reconnect with nobody in front of it.
- **AWAY has two meanings**, told apart by the seat: without one, the player has joined and not bought in. A player who rejoins with chips is therefore set ACTIVE, not AWAY.
- **"In a hand" is decided by the table's phase.** Seats stay ACTIVE between hands, so `removePlayerFromGame()` treats a seat as in a hand only when the phase is past PREDEAL. A leaver between hands is unseated at once; the deal also clears any OUT player first, so one is never dealt in.
- **`PlayerLeft`** tells clients the seat is free. Mid-hand it comes after `HandComplete`.
- Tests: `AwayAndLeavingPlayersTest`.

### Event store and admin hand replay

A forensic, god-view recording of every event, for admins to review hands.

- **`EventRecorder`** (`org.homepoker.recording`) is a `UserGameListener` that accepts *every* event, including other users' `UserEvent`s.
  - It tags table events with the current hand number (`currentHandByTable`).
  - Its body is wrapped in try/catch, so a recorder failure never breaks the game loop.
  - Its identity is `SystemUsers.EVENT_RECORDER_ID`. That identity is never persisted, and `removeGameListenersByUserId` refuses it.
- **`EventRecorderService` never blocks the game loop.**
  - Events go onto a bounded queue (`poker.recording.queue-capacity`, default 10000), drained by one virtual-thread worker.
  - On overflow the event is dropped and counted in `droppedEventCount`.
  - Serialization to the stored payload happens on the worker, not the loop thread.
  - `@PreDestroy` drains the queue.
- **Storage:** Mongo collection `recordedEvents`, indexed for replay (`MongoConfiguration`). `userId` on a record is the **recipient** of a `UserEvent`, never the actor.
- **Replay endpoint:** `GET /admin/replay/games/{gameId}/tables/{tableId}/hands/{handNumber}` (`ReplayController`).
  - Admin-only.
  - Results are ordered by `sequenceNumber`, then `recordedAt`.
  - An unknown hand returns an empty list.
- **Players are warned.** Replaying a hand from a game that isn't COMPLETED submits `AdminViewingReplayCommand`. The `GameManager` re-checks the admin role and broadcasts `AdminViewingReplay` to everyone. This extends the admin-visibility invariant in `CLAUDE.md`.
- **Known limitations:**
  - Recordings contain all hole cards and outlive deleted games.
  - They are deleted after `poker.recording.retention` (90 days) by a MongoDB TTL index, and that hand can then no longer be replayed.
  - After a restart, `seedHandTracker()` recovers hand numbers from the last 7 days of recordings.
  - Tests disable recording by passing a `null` `EventRecorderService` to `CashGameManager`.
- **Non-goals:** command replay (it would need a seedable production deck), state reconstruction, per-player-perspective replay, and an admin UI.

### Showdown winning-hand cards

- `ShowdownResult.Winner.winningCards` is the winner's best five cards, kickers included, as concrete cards (value and suit). The client highlights them without evaluating hands itself.
- **`HandResult.handCards`** is excluded from `equals`/`hashCode`/`compareTo`, so hand strength and tie logic are unaffected.
- **`BitwisePokerRanker.rankHand` resolves the cards after ranking** via `HandCardSelector.select()`, leaving the bitwise hot path untouched.
  - Each card is used once.
  - Flushes and straight flushes are restricted to the flush suit.
  - The A-5 wheel is handled.
  - `ClassicPokerRanker` does not populate `handCards`; only `BitwisePokerRanker` is used in production.
- A fold-win produces a "Last player standing" winner with empty `winningCards`.
- Only winners' revealed cards and community cards appear in the event.

### Showing hands at the showdown

- **Before this, no player ever saw another player's hole cards**, not even the winner's: `showCard` was set on the server and never sent.
- **The server paces the showdown**, so clients do not have to agree on timing. `SHOWDOWN` is a timed phase: one `CardsShown` per hand, `showdownRevealMilliseconds` (1.5 s) apart, then `ShowdownResult`, then the review period. The state machine is in `cash-game-state-management.md` ("Showdown order").
- **Order:** from the small blind clockwise through the live hands, up to and including the last hand that wins a pot. This is the house rule that was asked for, not the casino one (last aggressor first, and a beaten hand may muck in turn).
  - Every hand before the winner is shown even when it is already beaten.
  - With side pots, "the winner" is the last pot winner in that order, so every pot winner shows.
  - An uncontested pot (an uncalled bet coming back, or a side pot the others folded out of) does not count: getting your own chips back must not put a losing hand on show.
- **Hands after the last winner may muck.** Mucking is doing nothing; there is no muck command or event.
- **Anyone may show**, from the start of `SHOWDOWN` to the end of the review period: `ShowCards` with `cardIndexes` turns over one or both cards. That covers hands that could have mucked, folded hands, and the winner of a hand nobody called.
- **`CardsShown` is the only event that carries another player's hole cards**, and it lists only cards with `showCard = true`. `TableManager.sanitizeTable` follows the same rule for snapshots: a hidden card is dropped from the seat's list, not blanked. `ShowdownRevealTest` asserts both.
- **Chips move with `ShowdownResult`, not when `SHOWDOWN` starts**, so stacks do not announce the winner before the cards do.
- **`GameManager.initialGameSettings()`** exists so tests can run with `showdownRevealMilliseconds = 0`, which plays the whole showdown in one tick.
- **An all-in with cards to come is run out face up.** When betting ends before the river because nobody can bet any more (everyone left is all in, or one player has chips behind), every live hand is shown at once and the server deals one street per pause inside `SHOWDOWN`. Hands after the winner are shown too: nobody can act, so nothing is given away.
  - It does not happen while two or more players can still bet into a side pot.
  - An all-in called on the river has no cards to come, so it is an ordinary showdown in order.
- **Time to show.** The review period is 12 s (`reviewHandTimeSeconds`; it was 8, which players found too short to decide and click). A card shown by choice during the review also guarantees at least 6 s more of it (`showCardsReviewSeconds`), so a show in the last second is still seen and can be answered. The extension moves `phaseStartedAt`; nothing new is stored or sent.

### Chat

- **What:** a player types a message and everyone in the game sees it. `SendChatMessage` (command) is answered with `ChatMessage` (a sequenced `GameEvent`) to all, the sender included.
- **Game-wide, not per table.** One conversation for the whole game: a home game is usually one table, players who are watching or waiting for a seat can take part, and a player moved by table balancing keeps the conversation. There are no player-to-player messages.
- **Who may send:** anyone who has joined the game, in any game status. An observer without a `Player` record (an admin who has not joined) cannot.
- **Limits:** the server trims the text and rejects it when empty or over 500 characters (`SendChatMessage.MAX_MESSAGE_LENGTH`). There is no rate limit and no content filter.
- **Untrusted text:** the message is relayed as typed. Clients must render it as plain text; the Angular client uses interpolation only.
- **No history:** chat is not part of `GameSnapshot`, so a player who joins or reconnects sees only what is said from then on. The event store records chat like every other event.
- **Client:** the messages panel has an input, and so does the status row of the action panel, so a player can chat without leaving the table. That row is split in half: the turn and its clock on the left, the chat box with the add-on and settings icons on the right (on a phone the two halves stack). The action-panel box works on any turn. Chat rows share the log with game messages; while the panel is hidden behind a tab, the Messages tab shows a count of unread chat from other players.
- **Hints on the table:** chat from another player also appears along the top of the table as `Fred says "…"` and fades away over 5 seconds (`game-lobby/chat-hints/`). It is an HTML overlay on the table view, not a Phaser object, and never takes clicks. At most three show at once, and a long message is cut to two lines. The player's own message is hinted too, as `You said "…"`: typed from the action panel, it is the only sign at the table that it was sent. Only messages that arrive while the table is on screen are hinted.

### Emotes and throwables

- **What:** a player can play an emote over their own seat, or throw something at another player at their table. Both are decoration: neither touches the hand, and neither event carries seat, card or chip data.
- **The server only relays a name.** `SendEmote(emote)` is answered with `PlayerEmoted`, and `ThrowItem(item, targetUserId)` with `ItemThrown`: sequenced `TableEvent`s to everyone at the table, the sender included. How each one looks and moves is the client's business.
- **Per table, unlike chat.** They are drawn on seats, so they belong to the table stream. The sender must be seated at the table, and so must the target of a throw (never the thrower). Allowed in every table status and hand phase.
- **The lists are enums** (`Emote`, `ThrowableItem`), so the server rejects a name it does not know. They are expected to grow: adding one is an enum constant on the server and one registry entry on the client, and a client ignores a name it has no entry for.
- **Cooldowns are the server's.** The same item cannot be thrown again by the same player for 10 s (`ThrowItem.COOLDOWN_SECONDS`), whoever it is aimed at; other items stay available. Emotes are limited to one every 2 s per player (`SendEmote.COOLDOWN_SECONDS`). `ItemThrown` carries `cooldownSeconds` so the client can count down without knowing the number.
  - They live in memory in the `TableManager` (`Cooldowns`), are not persisted, and reset on a restart or when a player changes tables.
- **Client registry:** `phaser-table/utils/antics.ts` holds one entry per emote and throwable: label, the word that pops over the seat, an icon (one SVG path, stroked into a texture at scene start), and how it moves (`motion` for emotes; `flight` and `impact` for throwables).
- **The menu is a fan** of round buttons that opens from a seat's nameplate towards the middle of the table, so it stays on the canvas whichever seat it is on (`game-objects/antics-menu.ts`).
  - Tapping your own nameplate shows emotes on the inner ring and throwables on the outer ring; a throwable picked there is then aimed by tapping a player.
  - Tapping another player's nameplate shows throwables only, thrown at that player.
  - A ring's radius is computed from how many buttons it holds (`ringRadius`), so longer lists push the ring outward instead of overlapping.
  - A throwable on cooldown is dimmed and counts down in place of its name.
- **Animation:** `game-objects/antics-layer.ts`. An emote covers the player's avatar for about two seconds; a thrown item flies avatar to avatar and bursts, drips or lands, and the target's seat rocks. With reduced motion the emote and the item appear without moving.
- **A player can turn them off** ("Emotes and throwables" in the table settings, `showAntics`). Hidden means nothing is drawn and the menu does not open; the events still arrive and are dropped.
- **Not built:** sounds, a "favourites" choice for when the lists outgrow one ring each, and a log line in the messages panel.

### Who may see and change what

- **Admin users and the registration passcode have no default** in `application.yml`. The repository is public, so a default would let anyone register the admin account on a deployed server. A server without them does not start. Development values live in `application-local.yml`.
- **Profiles:** a user changes their own; an admin changes anyone's. The user ID in the path decides both who is checked and who is changed.
- **Games:** the owner or an admin may update or delete one (`CashGameService.requireOwnerOrAdmin()`). An update never changes the owner.
- **Contact details stay private.** Other players see a user's ID, name and alias. Email, phone and roles are dropped by a Jackson annotation on `Player.user` and `CashGameDetails.owner` rather than by each caller, so every snapshot and response that carries a player is covered, including future ones.
  - MongoDB mapping does not use Jackson, so stored games are unaffected. Event recordings do, so they leave contact details out too.
- **Hole cards are never logged**, at any level or under any profile. The game loop's debug log (on only in the `local` profile) says which event was sent, not what was in it, since a showdown result or a hand description gives cards away too. `SeatCard.toString()` hides its card, so a seat or table in a log line or an error message cannot leak one either. To see a hand's cards, use the admin replay.
- **Nor are contact details.** `User.toString()` leaves out the password hash, email and phone.
- **User search is admin only**, because its results include contact details.

### Limits on abuse

The aim is that a flood costs the sender, not the server: excess work is refused before it is done.

- **`RateLimiter`** is a small in-memory allowance per key (a burst, then one permit per interval). The number of keys is bounded; past that, new keys share one allowance. Being in memory is fine because a game already lives on one server.
- **Logins** are limited per address (20, then one every 3 s) and, for failures only, per account (10, then one every 30 s). **Registrations** are limited per address (10, then one every 6 min). The check comes before the password hash, which is expensive by design.
  - Accepted trade-off: someone who keeps failing to log in as a player can keep that player from signing in while they do it. Players already signed in are unaffected.
  - An IPv6 address counts as its /64 network.
- **The visitor's address** comes from `CF-Connecting-IP` through Tomcat's `RemoteIpValve`, which only believes it from a private address. `X-Forwarded-Proto` is handled the same way, and is what lets the WebSocket origin check recognise the public `https` site.
- **WebSockets:** per-user limits on messages and open sockets, and a limit on message length (values in `command-event-spec.md`).
  - One socket too many closes the oldest rather than refusing the new one, because a phone that changes network leaves dead sockets behind.
  - These closes use 1008, after which the client does not reconnect.
- **Storage:** 10 open games per user (admins have no limit), 20 uploaded files per user, and expiring recordings. A profile picture does not count, as each user has only one.
- **Error responses** and the `SystemError` event say nothing about the cause of an unexpected exception; it is logged instead. Malformed requests get a 4xx and are not logged as errors, so bots cannot fill the log with stack traces.
- **API docs are off** except under the `local` profile.
- **The JWT key is fixed only if one is configured.** Without one the server makes its own at each start, which signs everyone out, and logs a warning. The key is read once at startup; changing it needs a restart, which also drops open sockets (a token is checked only when a socket connects).

### Restarts and quiet connections

A deploy restarts the server, and that should cost the players a short wait, not chips or a turn.

- **Every game is saved at shutdown** (`CashGameService.shutdown()`, `GameManager.stopAndSave()`). An active game is otherwise saved only every `saveIntervalSeconds` (5s). The tick lock is taken and never released, so nothing happens after the save. Commands still in the queue are dropped: nobody has seen their effect.
  - This needs a normal stop (SIGTERM). After a crash or `kill -9` the last periodic save stands.
  - Shutdown waits at most 5s for running ticks, because Docker kills a container 10s after asking it to stop.
- **Time spent down is given back.** When a stored game is loaded, the player to act gets a full action timer and busted players a full rebuy window. Otherwise the first tick would time them out before anyone could reconnect.
- **A pending pause survives.** A pause or end that waits for hands to finish is held only in memory. An active game loaded with no table playing must have had one, so it is paused. A pending end also comes back as a pause, since ending cannot be undone; the admin ends the game again.
- **The client reconnects after every close except 1008 and 1009**, for about two minutes: as long as the disconnect grace period. It then fetches the game state but does not send `JoinGame` again, so a tab left open does not put back a player who was removed. Commands given while the socket is down are dropped, not sent later, when a fold could land in the next hand.
- **Heartbeat** (`websocket/Heartbeat`): a ping every 25s. Cloudflare closes a socket that is silent for 100s, which a quiet table easily is, and a client that vanished is noticed only because it stops answering.
  - Each socket has its own virtual thread, so a dead connection delays no other socket's pings.
- **A socket that cannot be written to never disturbs the game loop**: `WebSocketGameListener` catches every failure and closes that socket on another thread.

### Deterministic decks and pot-distribution tests

- **`Deck(List<Card>)`** is a production constructor that skips shuffling.
  - Table managers get their deck from a `Supplier<Deck>`, via `GameManager.deckSupplier()`: `Deck::new` by default, overridden in tests.
  - This made it possible to test *who wins* each pot, which random decks never allowed.
- **Test harness** (`poker-server/src/test/java/org/homepoker/test/`): `DeckBuilder` (cards in deal order, `"As"`/`"Td"` notation), `SplitPotScenarioFixture`, and `ShowdownAssert` (checks winners, chops, odd chips and chip conservation). The scenarios live in `SplitPotScenariosTest`.
- **Pot-distribution rules as implemented:**
  - **Uncalled bets are not returned.** The excess forms its own pot with only the bettor eligible, and the bettor wins it back at showdown. A pot with one live eligible hand is reported as `"Uncontested"` with no `winningCards`.
  - Folded contributors stay in a pot's eligible list; `evaluatePotWinners` skips folded seats at showdown.
  - The odd chip goes to the first winner left of the dealer.

---

## Client (`poker-client-angular`)

### Monorepo and combined build

- **The Angular client is a Gradle module**, `poker-client-angular`, built with `gradle-node-plugin` using a downloaded Node 24 and `npm ci`.
  - `npmBuild` hangs off `assemble`; `npmTest` hangs off `check`.
  - The module name leaves room for another client later.
- **The React client is a second Gradle module**, `poker-client-react` (Vite), wired the same way: `npmBuild` on `assemble`, `npmTest` (Vitest) on `check`.
- **The server packages one client, chosen at build time**: React by default, Angular with `-Pclient=angular`.
  - Both clients own the site root and the same routes (`/`, `/game/{id}`), so they cannot be served side by side without moving one under a path prefix.
  - `copyClientAssets` is a `Sync`, so switching clients leaves none of the other's files behind.
  - The React client keeps its static files under `/media/` and its bundles under `/assets/`, prefixes the Angular build already made public. It needed no new security rule.
- **Only `bootJar` and `bootRun` depend on `copyClientAssets`.** `:poker-server:test` never builds the client or downloads Node.
- **SPA routes are an explicit list** in `SpaForwardingController`, not a catch-all. A catch-all would turn unknown API paths into a 200 with the app shell.
  - A new client route must be added in both places; `app.routes.ts` has a comment pointing to the controller.
  - Unmapped static paths return 404 (`RestExceptionHandler`), without echoing the path.
- **The shell and static assets are public; the API is bearer-token only**, so serving the app unauthenticated is safe.
- **The client uses same-origin relative URLs.** The WebSocket URL is derived from `window.location`.
  - In development, `ng serve` proxies the API, the WebSocket and `/command-event-spec.md` to `:8080`.
  - CORS is kept for that dev loop.

### Buying in on joining

- **Joining a game does not seat you; buying in does.** The server only assigns a seat to a player with chips, and `start-game` needs two seated players. The lobby used to leave that to an inline field on the leaderboard, which nobody found.
- **Joining now opens a buy-in dialog** (`game-lobby/buy-in-dialog/`) whenever the local player has no chips and no seat. The choice is explicit: buy in (the amount starts at the game's maximum) or "Just watch".
  - Choosing to watch closes it and leaves a "Buy in" button in the lobby header. Getting chips re-arms it.
  - It is rendered inline by the lobby rather than through `ModalService`, because it needs live inputs (the maximum, the game status) and closes itself when the server confirms the chips.
- **When it shows is one pure, tested rule**, `buyInPrompt()`:
  - Only in `SEATING`, `ACTIVE` or `PAUSED`, the states in which the server accepts a buy-in. A player who joins a `SCHEDULED` game is asked as soon as seating opens.
  - A seated player with no chips is also asked (worded as a rebuy), but only once the hand is over (including `PREDEAL`, the wait for rebuys) or they are waiting. Mid-hand, zero chips means all in.
- **Showdown winnings are credited to the stack on `showdown-result`** in `game-state.service.ts`, instead of waiting for the next `hand-started`. Without that, a player who won while all in would look busted between hands and be offered a rebuy. `hand-started` remains authoritative.
- **A bust holds the whole table, for at most 30 seconds.**
  - The server keeps the table in `PREDEAL` until every busted player has bought in or `Table.rebuyDeadline` passes, and says so with `waiting-for-rebuys`. It deals the moment the last one rebuys.
  - Everyone sees who the table is waiting for and a countdown, in a plate in the middle of the felt (`table-view`). The busted player sees the same countdown in the rebuy dialog. The reason for the delay should never be a mystery to the players who still have chips.
  - A player who lets the time run out is removed from their seat (`player-unseated`) but stays in the game. To the client they are now the same as someone who joined and has not bought in: the dialog rewords itself to "Take a seat", and the "Buy in" button stays in the header. Before this, a busted player kept the seat indefinitely and the table paused again after every hand.
  - "Just watch" gives the seat up at once (`give-up-seat`), so nobody waits out the clock for someone who has decided. It is a separate command from `leave-game` because leaving marks the player `OUT` and announces that they left; a watcher is still in the game and can buy back in.
  - The dialog can be dismissed before the wait starts (it opens during the hand review, when the seat is still part of the hand and the server would refuse). The lobby therefore sends `give-up-seat` when both things are true, in whichever order they happen: the player chose to watch, and their table is waiting on them (`shouldGiveUpSeat`).
  - The deadline lives on the table, not only in the event, so a refresh mid-wait (table snapshot) still shows it. Pausing the game during the wait unseats nobody; the window restarts on resume.
- **The admin's Start Game button is replaced by a sentence** saying how many more players have to buy in, until two are seated. The leaderboard marks players without a seat as "Watching".

### Phaser table renderer

- **Phaser replaced the original CSS table renderer**, which has since been deleted.
  - `phaser-table-playground.html` was the no-build page the first version's visuals were tuned in. It predates the card-room refresh below and no longer matches the game objects.
- **Angular/Phaser boundary:**
  - `PhaserTableComponent` runs Phaser outside NgZone, to avoid needless change detection.
  - It pushes its inputs into a per-component `PhaserBridgeService`, a plain class holding BehaviorSubjects rather than an Angular injectable, which the scene reads.
- **Rendering:** the table redraws only when state changes; `renderState()` stays idempotent. Motion is layered on top by comparing what is on screen with the new state (see "Table motion").
- **Timer denominator:** the server sends only `actionDeadline`. The client treats the time remaining when it first sees a deadline as 100%.
  - *Open follow-up:* expose `timeToActSeconds` from the server.
- **Layout:**
  - Nine seats evenly spaced, 40° apart, starting at bottom centre (`utils/seat-layout.ts`).
  - All sizes are ratios of one unit, `min(canvas width, canvas height × 1.8)`, with pixel minimums, so a short canvas shrinks the table instead of cropping it.
  - A seat is two hole cards fanned behind a fixed-width nameplate (avatar disc, name, stack).
- **Look ("card room"):**
  - Shared colours, the two font roles and `prefersReducedMotion()` live in `phaser-table/table-theme.ts`; layout constants stay in each game-object file. The action panel's CSS repeats the same palette.
  - The display face is Alfa Slab One, self-hosted through `@fontsource` (no network at runtime) and registered in `angular.json`. `BootScene` waits for it (up to 1.5 s) because canvas text is drawn once with whatever font is loaded.
  - Chips, glows, sparks and rays are textures generated at scene start (`phaser-table/textures.ts`). There are no image assets.
  - The scene paints its own opaque room behind the table. This is required, not cosmetic: additive blending over a transparent canvas darkens instead of lightening.
- **Card privacy in the view:** the local user's cards are always face up; everyone else's follow `showCard`. Folded hands are removed from the table, except the local user's own, which stay faded.
- **Testing:** only the pure helpers in `phaser-table/utils/` are unit-tested (Jest). Rendering is verified by hand.
- **Non-goals:** mobile tuning, HiDPI canvas scaling.

### Profile pictures

- **What:** a player can upload a picture; their seat shows it in the avatar disc instead of their initial. No picture means the initial, as before.
- **Storage:** a picture is an ordinary uploaded file kept by the existing `FileService`, under an ID generated when it is saved. File IDs are never derived from a user ID: a predictable ID is a convention someone could aim at.
- **Mapping:** a small collection, `UserPictureRef` (user ID -> file ID), is the only link from a user to their picture file. It is not a field on `User`, because `User` is copied into game state and events. Setting a picture saves a new file, points the mapping at it, then deletes the file it replaced.
- **Who may write:** the file records the user who saved it (`userUploadedBy`), and `FileService.deleteFile` only lets that user or an admin delete it. Only the user themselves can set their picture, so the recorded owner of a picture file is always that user; the user or an admin can remove it. Reading is open to any signed-in user.
- **API:** `GET /users/pictures` returns the whole user ID -> file ID map in one request; a user missing from it has no picture. The image is read through the ordinary `GET /files/{fileId}`. `PUT /users/{userId}/picture` (returns the new file ID) and `DELETE /users/{userId}/picture` change it (`UserPictureController`). Accepted: JPEG, PNG, WebP, GIF up to 512KB.
- **Client upload:** the "Profile picture" item in the profile menu. The browser centre-crops and scales the chosen file to a 256px JPEG before uploading (`user/square-picture.ts`), so the server only ever stores small, uniform images.
- **Client display:** `UserPictureService` loads the map, downloads only the files of users who have a picture (with the bearer token, since `/files` needs authentication), and hands out object URLs. A file is downloaded once per session; a changed picture is a new file ID, so there is nothing to invalidate. The navigation bar uses it for the signed-in user (falling back to the bundled stock avatar).
- **At the table:** `PhaserTableComponent` follows the picture of each player at the table and passes URLs over the bridge. The scene draws each one onto a canvas as a circle and registers that as a texture (`utils/avatar-texture.ts`). The circle is baked in because Phaser masks do not apply inside containers. On the clock the picture is dimmed and the countdown is drawn over it.
- **In a game:** the map, limited to that game's players, is available over the game WebSocket: the `get-profile-pictures` command is answered with a `profile-pictures` user event (see `command-event-spec.md`). The client sends it each time a game snapshot arrives and each time a new player joins, so joining, reconnecting or a new arrival picks up pictures without a REST call. The answer covers only that game's players, so the client merges it into what it already knows rather than replacing it; outside a game (the navigation bar) it uses the REST endpoint. The game manager gets the lookup through `setProfilePictureLookup`, set by `CashGameService`, so the in-memory test fixtures need no database.
- **Freshness:** nothing is pushed when a picture changes. A picture changed mid-game shows for other players the next time they join or reconnect to the game.

### Whose turn it is

The seat on the clock has to be findable at a glance from anywhere on the screen, so several cues stack:

- **A pool of lamp light glides from seat to seat** as the action moves (`moveSpotlight`).
- **The seat grows and its glow pulses.** Its avatar disc becomes the countdown: seconds left as a number, with a ring that drains around it, plus a bar under the nameplate.
- **The clock changes colour as it runs down:** brass, then amber in the second half, then red and throbbing in the last five seconds or last fifth (`utils/timer-style.ts`).
- **When it is the local user's turn** a bobbing "Your turn" tag points at their seat, and the action panel below the table lights up, breathes, and shows the same countdown as a bar.
  - The tag sits beside the nameplate for seats above and below the table and above the cards for seats at the ends, which is wherever that seat's bet is not.
  - The panel's bar is a CSS animation whose duration is the time left when the deadline arrived; it is keyed by deadline so each new clock restarts it.

### Action feedback

- **`actionSeq`** (`game-state.service.ts`) increments on `player-acted` and `player-timed-out` and resets on `hand-started`. `lastAction` alone can't tell two identical consecutive actions apart, so the view could not re-trigger its feedback.
- **The action pops up on a placard over the player's cards** (`action-callout.ts`) in a per-action colour and fades after about 1.5 s. The nameplate itself never changes, so it keeps a fixed width.
  - The text and colour come from the pure, tested `computeBadgeState()`.
  - All-ins read "ALL IN", are larger, shake the camera briefly and throw sparks.
  - The scene forgets which actions it has announced when the hand number changes, because `actionSeq` restarts at each hand.
- **Folded seats** fade and lose their cards.
- **Message log:**
  - Action lines ("Alice raises to $X (all in)").
  - A client-only `kind: 'action' | 'showdown'` tag on `ClientGameMessage`; the wire format is unchanged.
  - Showdown lines get a "WINNER:" prefix; action lines are muted.

### Table motion

- **Motion is derived, not commanded.** There are no animation events. The scene compares the new state with what is drawn and animates the difference; if a diff is missed the table is still correct, just static.
- **Only changes within a hand animate.** On the first draw, or when the hand number changes, everything is redrawn in place.
- **Hole cards** fly out from the middle of the table to each seat that has just received cards, one seat after another. The local user's then turn face up.
- **Board cards** are dealt face down one after another and turned over.
- **A card that goes from face down to face up flips**, which is what reveals hands at showdown: each `cards-shown` event turns that seat's cards over.
- **Bets** are chip stacks (`utils/chip-stack.ts` picks colours by big blinds; decorative only). New chips slide in from the seat. When a round ends they fly to the pot, which counts up and bumps.
- **`prefers-reduced-motion`** turns off the shake, sparks, confetti, slides and pulses. State changes still show; they just happen in place.

### Sound

- **Every sound is synthesised in the browser** with the Web Audio API (`sound/synth.ts`): oscillators and bursts of filtered noise. There are no audio files to license, ship or load, and Phaser's own audio stays off.
- **Sound follows the event stream, not the renderer.** `TableSoundDirector` subscribes to `GameStateService.getEvents()`, which re-emits each server event after the state reflects it. Sound therefore keeps working when the table is not on screen, and never depends on a visual diff.
  - Only the table the local player is seated at is heard.
- **What plays:**
  - Actions: two knocks for a check, cards sliding for a fold, and a run of chips for a call, bet or raise that gets longer with the size of the action. An all-in is a thud and a long spill of chips. Blinds are two chips.
  - Cards: one flick per board card, and for the local player's own two hole cards only.
  - A pot being won: a chime and chips; a longer arpeggio when the local player wins.
- **The action clock** (`countdownCues()`, pure and tested):
  - A chime when the action reaches the local player, a single reminder 5 s into their turn and a double one at 15 s. These play only on your own turn: they are a nudge to act, and would be noise on every other player's.
  - One tick per second for the last five seconds of anyone's clock, the final one higher and doubled. Someone else's clock ticks at reduced volume.
  - The schedule is set from `action-on-player` and cancelled by anything that ends the turn. A client that connects mid-turn hears no countdown for that turn.
- **Mute** is a toggle in the lobby header, remembered in `localStorage['pokerSound.muted']`.
- **Browsers block sound until the user interacts with the page.** A cue requested before then is dropped, not queued.
- **The current sounds are placeholders.** They are good enough to play with, and are expected to be replaced by better ones (re-tuned synthesis or recorded samples). `SoundCue` and `renderCue()` are the seam: the director and the countdown rules don't care how a cue is produced.
- **Non-goals:** a volume slider, per-sound settings.

### Showdown / pot-winner presentation

- **Winners are announced on a placard** (`winner-banner.ts`) on the lower half of the felt, where the pot was, so the board above it stays readable. It pops in over turning rays and the amount counts up.
- **The pot is paid out:** the pot display hides, chips fly to the winning seat, and "+$X" rises off it with a burst of sparks. The winning seat grows and glows; every other seat dims.
- **Confetti falls only when the person at this screen wins**, and the headline reads "You win".
- **One pot at a time:**
  - `buildShowdownStages()` orders side pots smallest first and the main pot last. A split pot becomes one stage per winner.
  - Pot labels appear only when there are several pots.
  - Each stage shows for 4 s (`SHOWDOWN_STAGE_MS`).
- **The sequence starts when a new `potResults` object appears** (compared by identity, so unrelated updates don't restart it).
- **It aborts the instant `hand-started` clears it.** A showdown never delays the next hand.
- **The server's `winningCards` drive the highlight:** matched by value and suit (`card-match.ts`), with non-winning cards dimmed.
- **A fold-win shows the placard, the payout and the seat glow, with no hand line and no card highlight.**
- **Other hands that are face up stay readable** while a winner is presented: their seat is dimmed only slightly and their cards are not.
- **Showing cards by choice:** from `SHOWDOWN` to the end of the review period, while any of the local player's cards is still face down to the table (`canShowCards()`), tapping one of their own cards shows that card. Ignoring them mucks.
  - There is no on-table prompt. A "Show cards?" tag used to sit over the hand and was removed: players are expected to know to tap their cards. The pointer cursor over a card is the only cue.
  - A player's own cards are always face up to them, so a card they have shown rises and gets a brass outline.
  - Taps are hit-tested by the scene against the local seat (`SeatDisplay.showTargetAt`) and leave Phaser through `PhaserBridgeService.showCards$`, the bridge's only outbound stream.
  - A folded player's cards come back onto the table for everyone once they show one.
- **Non-goals:** modal celebrations.
