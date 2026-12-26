# Design Decisions

The lasting design decisions behind features built so far: the *what* and the *why*. The game and table state machines are covered separately in [`cash-game-state-management.md`](cash-game-state-management.md). The wire format for every command and event is in [`command-event-spec.md`](poker-server/src/main/resources/static/command-event-spec.md).

This document was distilled from the original per-feature specs and plans (removed from `docs/superpowers/`; see git history) and checked against the code as of 2026-09. Where the code differs from the original spec, the code wins and this document describes the code. The client sections were rewritten in 2026-12, when the React client replaced the original Angular and Phaser one.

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

**Client:** the reducer (`poker-client-react/src/game/reducer.ts`) checks every sequenced event against the last number it accepted for that stream.
- A repeat is dropped.
- A gap on a table stream asks for that table's snapshot (`get-table-state`) and ignores that table's events until it arrives; other tables carry on.
- A gap on the game stream asks for a game snapshot (`get-game-state`) in the same way.
- After every reconnect the client asks for a fresh game snapshot, since events sent while the socket was down are not repeated.

### Critical events: blinds and presence

- **`BlindPosted`** (TableEvent) is emitted from `TexasHoldemTableManager.postBlind()`.
  - All-in on a blind is expressed as `amountPosted` less than the blind; there is no separate event.
  - `BlindType` is SMALL/BIG, meant to be extended later (ANTE, STRADDLE, DEAD_BLIND).
  - Emission order at hand start: `BlindPosted(SMALL)` → `BlindPosted(BIG)` → `HandStarted` → `HoleCardsDealt` → `HandPhaseChanged` → `ActionOnPlayer`.
- **`PlayerDisconnected` / `PlayerReconnected`** (GameEvent).
  - A user may have several sockets, so `GameManager.activeListenerCounts` ref-counts listeners per user. Events fire only on 1→0 and 0→1 transitions.
  - Connect/disconnect is submitted as the internal commands `PlayerConnectedCommand` / `PlayerDisconnectedCommand` on the MPSC queue, so presence changes are serialized with player actions.
  - **Each connection refreshes the game's copy of the user** (`Player.user`), which is otherwise the profile as it was when they joined. The WebSocket handshake has just loaded the user, so the game loop does no database read. A profile change therefore shows in a game once that player reconnects or reloads the page; clients fetch a new game snapshot on `PlayerReconnected`.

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
- **A snapshot is a full copy.** Commands run before the table moves on, and events are serialized at the end of the tick. A snapshot that shared a live seat would carry the cards dealt in that same tick, so `sanitizeTable` copies the table and every seat. `WatcherSnapshotTest` covers it.
- **Who holds cards is public; which cards is not.** Because hidden cards are dropped, `TableSnapshot.seatsWithCards` lists the seats that hold a hand, so someone who joins or reconnects mid-hand can draw them face down. A watcher gets no `HoleCardsDealt`; the client draws the backs from `HandStarted.seats` once the phase becomes `PRE_FLOP_BETTING`, after dealt-in players have had their own cards.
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
- **Untrusted text:** the message is relayed as typed. Clients must render it as plain text; the React client only ever puts it in a text node.
- **No history:** chat is not part of `GameSnapshot`, so a player who joins or reconnects sees only what is said from then on. The event store records chat like every other event.
- **Client:** the chat and the hand log share one panel (`ChatView`): a column beside the table on a wide window, otherwise a panel that slides out over it. The message box is separate and always on the table's bottom bar, so a player can chat without opening the panel. While the panel is hidden, its button shows a count of unread chat from other players.
- **Hints on the table:** while the chat is not on screen, each message that arrives also appears just above the bottom bar for 6 seconds (`ChatHints`, `game/chatHints.ts`). At most three show at once; a busy chat pushes the oldest out early. The player's own message is hinted too, as "You": it is the only sign at the table that it was sent. Only messages that arrive while the table is open are hinted.

### Emotes and throwables

- **What:** a player can play an emote over their own seat, or throw something at another player at their table. Both are decoration: neither touches the hand, and neither event carries seat, card or chip data.
- **The server only relays a name.** `SendEmote(emote)` is answered with `PlayerEmoted`, and `ThrowItem(item, targetUserId)` with `ItemThrown`: sequenced `TableEvent`s to everyone at the table, the sender included. How each one looks and moves is the client's business.
- **Per table, unlike chat.** They are drawn on seats, so they belong to the table stream. The sender must be seated at the table, and so must the target of a throw (never the thrower). Allowed in every table status and hand phase.
- **The lists are enums** (`Emote`, `ThrowableItem`), so the server rejects a name it does not know. They are expected to grow: adding one is an enum constant on the server and one registry entry on the client, and a client ignores a name it has no entry for.
- **Cooldowns are the server's.** The same item cannot be thrown again by the same player for 10 s (`ThrowItem.COOLDOWN_SECONDS`), whoever it is aimed at; other items stay available. Emotes are limited to one every 2 s per player (`SendEmote.COOLDOWN_SECONDS`). `ItemThrown` carries `cooldownSeconds` so the client can count down without knowing the number.
  - They live in memory in the `TableManager` (`Cooldowns`), are not persisted, and reset on a restart or when a player changes tables.
- **Client registry:** `catalog` in `table/Reactions.tsx` holds one entry per emote and throwable: label, icon, a few synthesised notes, and for a throwable how it spins and what it bursts into.
- **The menu** opens from a button beside the player's own seat: a dial with two tabs, Emotes and Throwables. A throwable picked there is then aimed by clicking another player; Escape or the "Pick a player" button cancels. Throwables are disabled while nobody else is seated.
- **Animation:** an emote covers the player's portrait for a moment; a thrown item flies portrait to portrait in an arc and bursts. With reduced motion the item appears at its target without flying.
- **A player can turn them off** ("Sound & effects"). Hidden means nothing is drawn and the menu is not offered; the events still arrive and are dropped.
- **Not built:** a countdown on a throwable that is on cooldown (the server still refuses the throw), and a log line in the chat panel.

### Who may see and change what

- **Admin users and the registration passcode have no default** in `application.yml`. The repository is public, so a default would let anyone register the admin account on a deployed server. A server without them does not start. Development values live in `application-local.yml`.
- **Profiles:** a user changes their own; an admin changes anyone's. The user ID in the path decides both who is checked and who is changed.
- **Games:** the owner or an admin may update or delete one (`CashGameService.requireOwnerOrAdmin()`). An update never changes the owner.
- **Contact details stay private.** Other players see a user's ID, name and alias. Email, phone and roles are dropped by a Jackson annotation on `Player.user` and `CashGameDetails.owner` rather than by each caller, so every snapshot and response that carries a player is covered, including future ones.
  - An admin sees players' email and phone at the table. The server decides: `GameSnapshot.contacts` is filled in only when the user who asked is an admin, and is absent for everyone else. The event recorder drops it, so recordings hold no contact details.
  - MongoDB mapping does not use Jackson, so stored games are unaffected. Event recordings do, so they leave contact details out too.
- **Hole cards are never logged**, at any level or under any profile. The game loop's debug log (on only in the `local` profile) says which event was sent, not what was in it, since a showdown result or a hand description gives cards away too. `SeatCard.toString()` hides its card, so a seat or table in a log line or an error message cannot leak one either. To see a hand's cards, use the admin replay.
- **Nor are contact details.** `User.toString()` leaves out the password hash, email and phone.
- **Admins manage users** from the game browser (Users): make or unmake an admin, lock or unlock an account. The roles and the lock are stored with the user.
  - **The admins in `poker.security.admin-users` cannot be changed there**, so there is always someone who can get back in. At startup each of them who has registered is made an unlocked admin, since nobody could do it later. Taking one off the list leaves them an admin until another admin revokes it.
  - **A change applies at once.** REST requests read the user from the database each time. A game socket keeps the user it connected with, so `UserAccessChanged` closes that user's sockets; the client reconnects with the new roles, unless the account is locked.
  - **A locked user** cannot sign in and their tokens are refused. In a running game they count as disconnected, so the grace period decides when they lose their seat. Only someone who gives the right password is told that the account is locked.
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

## Client (`poker-client-react`)

How the client is put together, file by file, is in [`poker-client-react/README.md`](poker-client-react/README.md). This section records the decisions.

### Monorepo and combined build

- **The client is a Gradle module**, `poker-client-react` (Vite), built with `gradle-node-plugin` using a downloaded Node 24 and `npm ci`.
  - `npmBuild` hangs off `assemble`; `npmTest` (Vitest) hangs off `check`.
- **The server packages the client** and serves it from the site root. `copyClientAssets` is a `Sync`, so files a newer build no longer produces do not linger.
- **Only `bootJar` and `bootRun` depend on `copyClientAssets`.** `:poker-server:test` never builds the client or downloads Node.
- **SPA routes are an explicit list** in `SpaForwardingController`, not a catch-all. A catch-all would turn unknown API paths into a 200 with the app shell.
  - The client's routes are `/` and `/game/{id}` (`src/main.tsx`). A new one must be added in both places.
  - Unmapped static paths return 404 (`RestExceptionHandler`), without echoing the path.
- **The shell and static assets are public; the API is bearer-token only**, so serving the app unauthenticated is safe.
  - Static files live under `/media/` and bundles under `/assets/`; those two prefixes are the only public ones besides the shell.
- **The client uses same-origin relative URLs.** The WebSocket URL is derived from `window.location`.
  - In development, Vite proxies the API and the WebSocket to `:8080` and rewrites the socket's `Origin`, so the server needs no allowed-origin entry for the dev server.
- **There was a second client.** The original Angular client, with a Phaser table, was deleted in 2026-12 once the React client covered the game. The server could package either one (`-Pclient=`); that switch went with it.

### State and rendering

- **State is one pure reducer**, `reduce(state, event) → { state, commands }` (`game/reducer.ts`). It never touches the socket: it returns the commands it wants sent, which keeps it testable without a connection.
- **The DOM is the source of truth for layout and accessibility.** Seats, cards, chips and controls are ordinary elements. The 3D scene (`TableScene.tsx`, React Three Fiber) reads the DOM cards' positions and draws over them; if WebGL is not available, or the scene fails, the CSS cards are shown instead. The camera button then restarts the 3D view in place, without a reload.
  - Anything that changes the layout under the 3D cards must not move the board without the scene knowing. That is why the winner announcement grows with a transform, not a larger font.
- **Seats are rotated so the player sits at the bottom.** Tables of 4, 6 and 9 seats use fixed places around the rail.
- **Pill, hand and bet are one unit** (2026-12). Bets used to be written over the cards. Now a seat is a pill with the portrait at its outer end, the hand comes out from behind it towards the middle, and the bet lies just past the hand.
  - All three are placed in `table.css` and `poker.css` from the same few measures (`--pill-w`, `--pill-h`, `--card`, `--peek`, `--out`, `--in`), so moving a seat moves everything with it. The 3D scene draws hands exactly where the DOM has them, above the rail; it must not adjust their positions itself, which is how the bets came to be on top of them.
  - Face-down cards show half (`--peek`), to save room. A hand slides all the way out when a card in it turns face up, and the player's own is always out in full, because a half-hidden card would lose its suit.
  - The last action, or the name of a shown hand, sits on the pill's far edge from the cards.
- **Card privacy in the view:** the local user's cards are always face up to them; everyone else's follow `showCard`. Folded hands stay on the table, dimmed, until the next hand; they stay face down unless their owner shows a card.

### Buying in on joining

- **Joining a game does not seat you; buying in does.** The server only assigns a seat to a player with chips, and `start-game` needs two seated players.
- **Joining opens a buy-in dialog** (`BuyInDialog`) whenever the local player has no chips and no seat. The choice is explicit: buy in or "Just watch".
  - Choosing to watch closes it and leaves a "Buy in" button under the table; an empty seat also offers "Take a seat". Getting chips re-arms the dialog.
- **When it shows is one pure, tested rule**, `buyInPrompt()` (`game/buyIn.ts`):
  - Only in `SEATING`, `ACTIVE`, `BALANCING` or `PAUSED`. A player who joins a `SCHEDULED` game is asked as soon as seating opens.
  - A seated player with no chips is also asked (worded as a rebuy), but only once the hand is over (including `PREDEAL`, the wait for rebuys) or they are waiting. Mid-hand, zero chips means all in.
- **Showdown winnings are credited to the stack on `showdown-result`** in the reducer, instead of waiting for the next `hand-started`. Without that, a player who won while all in would look busted between hands and be offered a rebuy. `hand-started` remains authoritative.
- **A bust holds the whole table, for at most 30 seconds.**
  - The server keeps the table in `PREDEAL` until every busted player has bought in or `Table.rebuyDeadline` passes, and says so with `waiting-for-rebuys`. It deals the moment the last one rebuys.
  - Everyone sees that the table is waiting for rebuys and for whom, in the middle of the felt. The busted player sees the deadline in the rebuy dialog. The reason for the delay should never be a mystery to the players who still have chips.
  - A player who lets the time run out is removed from their seat (`player-unseated`) but stays in the game. To the client they are now the same as someone who joined and has not bought in.
  - "Just watch" gives the seat up at once (`give-up-seat`), so nobody waits out the clock for someone who has decided. It is a separate command from `leave-game` because leaving marks the player `OUT` and announces that they left; a watcher is still in the game and can buy back in.
  - The dialog can be dismissed before the wait starts (it opens during the hand review, when the seat is still part of the hand and the server would refuse). The client therefore sends `give-up-seat` when both things are true, in whichever order they happen: the player chose to watch, and their table is waiting on them (`shouldGiveUpSeat`).
  - The deadline lives on the table, not only in the event, so a refresh mid-wait (table snapshot) still shows it. Pausing the game during the wait unseats nobody; the window restarts on resume.
- **The admin's "Start the game" button is replaced by a sentence** saying two players must buy in, until two are seated.

### Profile pictures

- **What:** a player can have a picture; their seat shows it instead of a stock portrait. No picture means a stock portrait chosen from the user ID.
- **Storage:** a picture is an ordinary uploaded file kept by the existing `FileService`, under an ID generated when it is saved. File IDs are never derived from a user ID: a predictable ID is a convention someone could aim at.
- **Mapping:** a small collection, `UserPictureRef` (user ID -> file ID), is the only link from a user to their picture file. It is not a field on `User`, because `User` is copied into game state and events. Setting a picture saves a new file, points the mapping at it, then deletes the file it replaced.
- **Who may write:** the file records the user who saved it (`userUploadedBy`), and `FileService.deleteFile` only lets that user or an admin delete it. Only the user themselves can set their picture, so the recorded owner of a picture file is always that user; the user or an admin can remove it. Reading is open to any signed-in user.
- **API:** `GET /users/pictures` returns the whole user ID -> file ID map in one request; a user missing from it has no picture. The image is read through the ordinary `GET /files/{fileId}`. `PUT /users/{userId}/picture` (returns the new file ID) and `DELETE /users/{userId}/picture` change it (`UserPictureController`). Accepted: JPEG, PNG, WebP, GIF up to 512KB.
- **In a game:** the map, limited to that game's players, is available over the game WebSocket: the `get-profile-pictures` command is answered with a `profile-pictures` user event (see `command-event-spec.md`). The client sends it each time a game snapshot arrives and each time a new player joins, so joining, reconnecting or a new arrival picks up pictures without a REST call. The game manager gets the lookup through `setProfilePictureLookup`, set by `CashGameService`, so the in-memory test fixtures need no database.
- **Client display:** `usePictures` downloads only the files of players who have a picture (with the bearer token, since `/files` needs authentication) and hands out object URLs. A file is downloaded once per session; a changed picture is a new file ID, so there is nothing to invalidate.
- **Freshness:** nothing is pushed when a picture changes. A picture changed mid-game shows for other players the next time they join or reconnect to the game.
- **Client upload:** the profile dialog (`src/profile/`), opened from the player's name in the game browser and from the table's toolbar. The browser centre-crops and scales the chosen file to a 256px JPEG before uploading (`squarePicture.ts`), so the server only ever stores small, uniform images.
  - After a change at the table the client asks for the game's pictures again, so the player's own seat shows it at once. Other players still see it when they next join or reconnect.
- **The same dialog edits the player's details and password** (`POST /users/{userId}/update` and `/password`). Saved details are carried into the stored session. A name changed mid-game does not reach a game already joined: the game keeps the copy of the user it was given.

### Whose turn it is

The seat on the clock has to be findable at a glance from anywhere on the screen, so several cues stack:

- **The seat gets a bright ring and a pulsing glow** around its portrait and name plate.
- **A ring drains around the portrait** as the clock runs down (`Clock`).
  - *Timer denominator:* the server sends only `actionDeadline`. The client treats the time remaining when it first sees a deadline as 100%. *Open follow-up:* expose `timeToActSeconds` from the server.
- **When it is the local user's turn** a soft two-note chime plays, the line in the middle of the table reads "Your turn", and the action bar replaces the waiting note under the table.

### Acting ahead of your turn

While a live player waits on others in a betting round, the bar under the table offers checkboxes for what to do when the action reaches them: "Check" alone while they owe nothing, and "Fold" or "Call $X", one ticked at most, once a bet leaves them owing chips. "Check" also shows to a player who has already matched the bet, or has the big blind, since someone may still raise.

- **The choice stays in the browser** until the action reaches the player, and then goes out as an ordinary `PlayerActionCommand`. The server's `PlayerIntent` is not used: it cannot be withdrawn, and a call intent is applied to whatever the bet has become, so a raise just before the turn could cost more than the player agreed to.
- **A choice remembers the betting it was made against** (`game/preAction.ts`) and lapses when that changes. Each lasts one betting round. Check and call also lapse when the current bet changes; a fold stands through raises.
- **A ticked "Check" never becomes a fold.** When someone bets, the box is replaced by "Fold" and "Call", both unticked. A choice is used up once it acts, so a player who checked this way and then faces a bet chooses again.
- **The checkboxes line up with the fold and check/call buttons** (which is why "Check" is not at the far left) that replace them, so a click just as the turn arrives does not land on a raise.

### Action feedback

- **The last action shows as a badge on the player's name plate** ("Call $2", "Raise $6", "All in"), in a per-action colour.
- **Folded seats** fade, and their cards dim but stay in place. Removing them at once looked like a glitch.
- **Hand log:** action lines ("Alice raises to $X (all in)") and win lines sit in the same panel as chat, under their own tab.

### Table motion

- **Motion is derived, not commanded.** There are no animation events. `Choreographer` (`table/choreography.ts`) compares the cards on screen with the ones on screen last time and works out which just arrived or just turned over; if a difference is missed the table is still correct, just static. This keeps it independent of which events, or snapshot, put the cards there.
- **Hole cards** are dealt from the deck one at a time around the table, twice, starting after the dealer.
- **Board cards** slide out one after another.
- **A card that goes from face down to face up flips**, which is what reveals hands at showdown; both cards of a hand turn together.
- **The first look at a table deals what is there**, so a seat taken mid-hand still sees the cards go out.
- **`prefers-reduced-motion`** turns off flights, sparks, confetti and pulses. State changes still show; they just happen in place.

### Sound

- **Effects are synthesised in the browser** with the Web Audio API (`table/roomAudio.ts`): short samples of filtered noise and tones rendered once, then scheduled on the audio clock. Only the room ambience is a recorded file, one per room theme.
- **Sound follows the event stream, not the renderer**: chips for a call, bet or raise (longer for a bigger bet), blinds, the pot being pushed, a rising flourish when the local player wins, and the turn chime. Card sounds are the exception: they follow the choreography, one per card dealt or turned.
  - Sounds are panned towards the seat they come from. Only the table on screen is heard.
- **The player mixes it** ("Sound & effects"): a level each for room, chips, cards and reactions, and mute, remembered in `localStorage['pokerReact.sound']`.
- **Browsers block sound until the user interacts with the page.** The first tap on the table starts it.
- **Not built:** countdown ticks for the last seconds of a clock, which the Angular client had.

### Showdown / pot-winner presentation

- **The winner is announced in the middle of the table**: "You win $X" or "Alice wins $X", larger and in gold, with the winning hand's name under it. Several winners read "Split pot".
- **The pot is paid out** (`table/Celebration.tsx`): the pot display hides, chips cross the table to each winning seat in proportion to its share, the seat bumps and throws sparks as they land, and "+$X" rises off it. The winning seat gets a gold plate, a crown and a pulsing ring; every other seat's portrait and name plate dim, while their cards stay readable.
- **Confetti and a flourish only when the person at this screen wins.**
- **All winners at once.** The Angular client presented one pot at a time; this one sums what each winner collects across pots (`game/payouts.ts`) and pays them together.
- **It plays from the live `showdown-result` event, not from state**, so joining or reconnecting after a hand ended does not replay it. It removes itself after about five seconds and never delays the next hand.
- **It only decorates.** The amounts, the highlight and the announcement are drawn by the table itself, so nothing is lost with reduced motion or when a seat cannot be found.
- **The server's `winningCards` drive the highlight:** matched by value and suit, with non-winning cards dimmed.
- **A fold-win shows the announcement, the payout and the seat highlight, with "Everyone else folded" and no card highlight.**
- **Showing cards by choice:** from `SHOWDOWN` to the end of the review period, while any of the local player's cards is still face down to the table, clicking one of their own cards shows that card. Ignoring them mucks.
  - A callout under the table says so for as long as there is a card to show. An earlier "Show my cards" button showed both at once and was removed in favour of choosing each card.
  - A player's own cards are always face up to them, so a card the table can see carries a "Shown" tag.
  - A folded player's cards turn over where they lie once they show them.
- **Non-goals:** modal celebrations.
