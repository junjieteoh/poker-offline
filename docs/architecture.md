# Architecture

Poker Offline keeps the chips for a poker game played with real cards. This page explains where the state lives, how an action travels from a phone to the table, and why it works that way.

## One object owns each room

Each room is one Cloudflare Durable Object, found by its room code. It holds the table in memory, saves it to its own SQLite storage, and handles one request at a time. Two players who tap at the same moment therefore cannot both act on the same table. Rooms share nothing, so a busy room does not slow down another one.

The Worker in front of the rooms serves the web app, applies request limits, and passes API calls to the right room.

| Request                         | Purpose                           |
| ------------------------------- | --------------------------------- |
| `POST /api/rooms`               | Create a room and become its host |
| `POST /api/rooms/:code/join`    | Join a room, without a seat       |
| `GET /api/rooms/:code/snapshot` | Read the table                    |
| `GET /api/rooms/:code/ws`       | Open the live connection          |

Creating or joining a room returns a random token. The phone keeps the token and sends it with every later request. The server never includes tokens in the table state that it broadcasts.

## How an action reaches the table

1. The phone sends a command, such as `{ type: 'raise', to: 120 }`, with a unique ID and the sequence number of the table it was looking at.
2. The room checks the token and the message format.
3. If the room has already processed that ID, it replies with the current table and changes nothing.
4. If the sequence number is old, the room rejects the command and sends the current table.
5. The engine checks the rules and returns the next table. If the chips no longer add up, the room rejects the command.
6. The room saves the table and the event in one transaction. Then it confirms the command and sends the new table to every phone.

A phone keeps one unconfirmed command in local storage. After a lost connection or a refresh, it sends that command again with the same ID. The room remembers at least the latest 250 IDs. A retry that is older than that still fails the sequence check in step 4.

Every update carries the whole table instead of a list of changes. A table has at most 30 people, so the message stays small, and a phone that missed ten updates needs only the next one.

## The engine is separate from the server

`engine/game.ts` exports `applyCommand(state, actorId, command)`, which returns a new state or throws a `GameError` with a message for the player. It does not read storage or the network. The server uses it to decide what happens. The app imports the same file to show which actions are legal.

Pots come from what each player has put in. The code sorts the players who are still in the hand by that amount, and each distinct amount closes one pot. Chips from folded players fill the pots they reach but never create a new one.

## Connections

A phone sends a small heartbeat every five seconds. Cloudflare answers it without waking the room's code, so an idle table costs little. If a phone hears nothing for 25 seconds, it reconnects, waiting up to eight seconds between attempts.

The service worker caches the app's files so that it opens quickly. It does not make the game work without a connection. A new version loads only after a player leaves the room screen.

## Code map

| Path            | Contents                                                      |
| --------------- | ------------------------------------------------------------- |
| `engine/`       | Poker rules, pots, chip accounting, session review            |
| `worker/`       | HTTP routes, the room object, storage, request limits         |
| `shared/`       | Types and message validation used by the app and the server   |
| `src/home/`     | Create or join a table                                        |
| `src/room/`     | The table, betting controls, live connection, sounds          |
| `src/sheets/`   | Raise, showdown, ledger, menu, host controls, results         |
| `src/theme.css` | The current look, layered over the layout in `src/styles.css` |
| `scripts/`      | Multiplayer checks that use real WebSockets                   |
| `tests/`        | Browser tests                                                 |

On macOS, `npm run poker` serves the app at <http://poker.localhost>. It opens port 80 on the loopback interface only and stops when you press Ctrl+C.
