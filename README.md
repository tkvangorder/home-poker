# Poker Server Overview

This is a sandbox environment for experimenting with Spring to implement a poker server for use as a "remote" home game.
There are surprisingly few choices out there to simulate a private home game. This project is an attempt to scratch that
itch while giving us an excuse to study WebSockets, Loom, and structured concurrency. The server lives in `poker-server`
and a React client lives in `poker-client-react`; a production build packages both into one jar.

## Dev Setup

This project is built with Java 25 and you will need to have a Java 25 JDK installed on your machine. I recommend
https://sdkman.io/ for managing your Java installations. If you are running locally, you will also need docker. This
project provides a docker-compose file for starting up a mongo server within a docker container.

## Running locally

- You need to have Java 25 installed and set as your active JDK (e.g., `sdk use java 25.0.2-tem`).
- You need to have docker installed and running on your machine.
- You need a REST client for submitting requests to the server (e.g., Postman, httpie, or curl).

### Starting the server & registering an admin user

1. Ensure docker or podman are installed and running on your machine
2. Start the Mongo database (from the root directory of the poker-server) via `docker-compose up`
3. Build and run the server (from the root directory) via `./gradlew :poker-server:bootRun`. The first run downloads Node and builds the React client; open `http://localhost:8080/` for the UI.
4. Register an admin user using the rest endpoint `http://localhost:8080/auth/register`. `bootRun` uses the `local`
   Spring profile, whose defaults (`poker-server/src/main/resources/application-local.yml`) are the admin login ID
   `admin` and the registration passcode `1234`. To run the server another way (an IDE or the jar) for development,
   set `SPRING_PROFILES_ACTIVE=local`.

### Configuring a deployed server

The server will not start until both of these environment variables are set. Do not use the `local` profile: its values
are public.

| Variable                    | Meaning                                                              |
|-----------------------------|----------------------------------------------------------------------|
| `POKER_SECURITY_ADMINUSERS` | Login IDs that are admins, separated by commas                       |
| `POKER_SECURITY_PASSCODE`   | The passcode a person must give to register; use a long random value |

These are optional:

| Variable                          | Meaning                                                                                   |
|-----------------------------------|-------------------------------------------------------------------------------------------|
| `POKER_SECURITY_JWTVERIFICATIONKEY` | The key that signs login tokens. Without it, every restart signs everyone out           |
| `POKER_RECORDING_RETENTION`       | How long recorded hands are kept for replay, e.g. `30d`. The default is `90d`             |
| `POKER_SECURITY_ALLOWEDORIGINS`   | Other sites whose pages may open a game WebSocket. The server's own pages always may      |

Generate the key with `openssl rand -base64 32` and keep it as safe as the passcode: anyone who has it can sign in as any
user, including an admin. To change it, set a new value and restart the server. That signs everyone out, so it is also
what to do if the key leaks.

Login and registration limits are kept per visitor address. Behind Cloudflare Tunnel that address comes from the
`CF-Connecting-IP` header, which is trusted only when the request reaches the server from a private address.

**Register the admin accounts yourself before sharing the passcode.** Whoever registers an admin login ID first becomes
that admin.

Admins can make other users admins, and lock or delete accounts, under **Users** in the game browser. The users on the
`POKER_SECURITY_ADMINUSERS` list cannot be changed there. Someone who is added to the list after registering becomes an
admin at the next restart. Someone who is taken off it stays an admin until another admin revokes it.

## React client

`poker-client-react` is the browser UI. For a fast dev loop run `npm start` inside that directory while the server runs; the Vite dev server on `http://localhost:5173` proxies API and WebSocket calls to `:8080`. See [poker-client-react/README.md](poker-client-react/README.md).

## REST Clients!

The server is designed to be client-agnostic. You can use any REST client to interact with the REST endpoints to
register users and manage games. Under the `local` profile the server publishes
swagger documentation for the REST endpoints at `http://localhost:8080/swagger-ui/index.html`.

## WebSocket Client interactions

The actual poker game interactions (e.g., joining a game, placing bets, etc.) are designed to be done via a
WebSocket client. The client builds the WebSocket URL from the page origin (`ws://` or `wss://` plus the page host) at
path `/ws/games/{gameId}?token={jwt}`; when running the jar locally that is `ws://localhost:8080/ws/games/{gameId}`. You
will need to include a valid JWT token in the initial connection request in order to authenticate with the server and
receive game updates. 

See [command-event-spec.md](poker-server/src/main/resources/static/command-event-spec.md) for details on the command and event specifications for client-server interactions.

## Design docs

- [deployment.md](deployment.md): the plan for hosting a beta on DigitalOcean behind Cloudflare.
- [cash-game-state-management.md](cash-game-state-management.md): game- and table-level state machines and hand flow.
- [design-decisions.md](design-decisions.md): the reasoning behind shipped features (event sequencing, replay, disconnect eviction, the combined build, the React table, and more).
