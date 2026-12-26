# poker-client-react

The browser client for the home-poker server, built with React and React Three Fiber. Its look comes from the
`react-poker` prototype: the themed rooms, the 3D felt and cards, reactions and the Studio. The
game itself is the real server's: seating, buy-ins, blinds, betting, side pots and showdowns.

It is a Vite app and a Gradle module. For deployment, Gradle builds it and packages it into the
server jar, which serves it from the site root. For development, Vite serves it on its own with
hot reload and proxies the API to a running server.

## Run it

Packaged into the server (what a deployment runs):

```bash
./gradlew :poker-server:bootRun      # builds this client, serves it at http://localhost:8080
./gradlew :poker-server:bootJar      # the same client inside the deployable jar
```

In development mode, separate from the server:

```bash
# 1. The server, with MongoDB running (docker-compose up) and the local profile for its dev defaults
SPRING_PROFILES_ACTIVE=local ./gradlew :poker-server:bootRun

# 2. The client
cd poker-client-react
npm install
npm start            # http://localhost:5173
```

Vite proxies `/auth`, `/users`, `/cash-games`, `/files` and the `/ws` WebSocket to
`http://localhost:8080`; set `POKER_SERVER` to point it elsewhere. The proxy rewrites the
WebSocket `Origin` to the server's own, because the server accepts game sockets only from its
own pages. That is why the dev server needs no entry in the server's allowed origins.

With the `local` profile, `admin` is an admin user and the registration passcode is `1234`.
Register a few players, create a game from the lobby, buy in as each player, then start the game
from the host key (top right, admins only).

```bash
npm test             # vitest: reducer, betting, buy-in, cards, choreography
npm run build        # type-check and bundle into dist/ (Gradle: :poker-client-react:npmBuild)
```

## How it is put together

| Path | What it does |
| --- | --- |
| `src/api/` | Wire types (from `command-event-spec.md`), REST calls and session, the reconnecting `GameSocket` |
| `src/game/reducer.ts` | Pure `reduce(state, event) → { state, commands }`. Checks the game and per-table sequence numbers, drops repeats, and on a gap asks for a fresh snapshot instead of guessing |
| `src/game/useGame.ts` | Owns one socket per game, feeds the reducer, sends the commands it asks for |
| `src/game/betting.ts` | What the action bar may offer: call amount, min and max raise-to, pot-sized raises |
| `src/game/buyIn.ts` | When to offer a seat, a rebuy or nothing |
| `src/table/Table.tsx` | The table view: seats rotated so you sit at the bottom, controls, HUD, notices |
| `src/table/TableScene.tsx`, `choreography.ts` | The 3D layer. It reads the DOM cards' positions and animates deals, board cards and reveals |
| `src/table/Celebration.tsx`, `src/game/payouts.ts` | A pot going to its winners: chips cross the table, the seat sparks, the amount rises off it, and confetti falls when you win |
| `src/table/ActionBar.tsx` | Fold, check/call, bet/raise with presets, an amount box with up/down arrows, and keys F, C/K, R/B |
| `src/table/PreActionBar.tsx`, `src/game/preAction.ts` | Checkboxes to act ahead of your turn: check, or fold/call when there is a bet to match. When they show, when a choice lapses and what it sends |
| `src/table/ChatHints.tsx`, `src/game/chatHints.ts` | The last three chat messages, shown just above the bottom bar for about six seconds each while the chat is not on screen |
| `ChatView`, `ChatBox` in `src/table/Panels.tsx` | The chat and hand log: a column beside the table from 1100px wide, otherwise a panel that slides out from the right over the table. A chat icon by the message box brings it out while it is hidden. The message box is separate and always on the right of the table's bottom bar, with Standings on the left |
| `src/game/settings.ts` | The player's table settings, kept in `localStorage`: whether a bet arrow steps by a small or a big blind, and whether amounts show in dollars, big blinds or both |
| `src/table/Reactions.tsx`, `roomAudio.ts`, `Studio.tsx` | Emotes and thrown items (the server's enums), synthesised room sound, per-player room styling |
| `src/profile/` | The player's own profile, opened from the game browser's bar and the table's toolbar: picture (cropped to a 256px square in the browser), details and password |
| `src/lobby/` | The title page (log in, sign up) and, once signed in, the game browser (game list, search, create game) |

The DOM is the source of truth for layout and accessibility. The 3D scene only draws what the DOM
lays out, and if WebGL is not available the CSS cards are shown instead.

Files in `public/` live under `public/media/`, and Vite puts bundles under `assets/`. The server
serves `/media/**` and `/assets/**` without a login, so a new static file belongs in one of those;
anywhere else it would need an entry in `WebSecurityConfiguration`. Client routes (`/`,
`/game/{id}`) must be listed in `SpaForwardingController`.

### Outdoor masks

Each room's image has a mask beside it, `public/media/<image>-outside.png`, named by `outside` in
`src/table/themes.json`. It is the same size as the image: opaque where the outdoors shows, and
transparent over the room, window frames, and whatever stands in front of the view. To keep an
effect outside the windows, add it to the `.environment.rain` rule in `src/styles/studio.css`
that sets `mask-image: var(--outside)`. If a room's image changes, its mask must be redrawn to match.

## Privacy

The client only shows what the server sends. The server strips other players' hole cards and
intents. A folded player's cards stay hidden unless that player chose to show them.

## Not done yet

- **Pre-action intents** (`PlayerIntent`: check/fold in turn, call any): the server supports them,
  but this client does not offer them yet.
- Room styling is kept per player in `localStorage`, because the server has nowhere to keep it.
  Each game's default room is derived from its id.
