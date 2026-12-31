# Architecture

Poker Offline keeps the chips for a poker game played with real cards. This page explains where the state lives, how an action travels from a phone to the table, and why it works that way.

## One small database for each table

There is no central database. Each table is one Cloudflare Durable Object, found by its room code: a small program with private SQLite storage that handles one event at a time. Two players who tap at the same moment therefore cannot both act on the same table. Tables share nothing, so a busy one does not slow down another.

The Worker in front of the tables serves the web app, applies request limits, checks requests, and passes them to the right table.

| Request                         | Purpose                            |
| ------------------------------- | ---------------------------------- |
| `POST /api/rooms`               | Create a table and become its host |
| `POST /api/rooms/:code/join`    | Join a table, without a seat       |
| `GET /api/rooms/:code/snapshot` | Read the table                     |
| `GET /api/rooms/:code/ws`       | Open the live connection           |

Creating or joining a table returns a random token. The phone keeps it and sends it with every later request. The server never includes tokens in the state that it broadcasts.

### What it stores

Each table saves one value under the key `record`:

| Field               | Contents                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| `state`             | What the phones show: nicknames, seats, chips, the current hand, and the last 100 lines of history |
| `sessions`          | The secret token of each player                                                                    |
| `processedCommands` | The IDs of the last 300 actions, so that a repeated one is recognized                              |
| `undoSnapshot`      | The table before the last bet, fold or award, so that it can be reversed                           |

It is one value and not several SQL tables because every action reads and changes it as a whole, and nothing ever searches it. Saving it once also means that the chips and the history can never disagree.

The database holds no accounts, email addresses, cards or money. A table deletes everything it holds after 30 days without use.

## How an action reaches the table

1. The phone sends a command, such as `{ type: 'raise', to: 120 }`, with a unique ID and the sequence number of the table it was looking at.
2. The table checks the token and the message format.
3. If it has already processed that ID, it replies with the current state and changes nothing.
4. If the sequence number is old, it rejects the command and sends the current state.
5. The engine checks the rules and returns the next state. If the chips no longer add up, it rejects the command.
6. The table saves the new state, then sends it to every phone. Cloudflare holds these messages until the save is on disk.

A phone keeps one unconfirmed command in local storage. After a lost connection or a refresh, it sends that command again with the same ID. A retry so old that its ID is forgotten still fails the sequence check in step 4.

Every update carries the whole state instead of a list of changes. A table has at most 30 people, so the message stays small, and a phone that missed ten updates needs only the next one.

## The engine

`engine/` holds the poker rules. `applyCommand(state, actorId, command)` returns a new state, or throws a `GameError` with a message for the player. Each command is one entry in a table of rules: who may give it, in which phases, and what it does. `play` in `engine/undo.ts` adds undo and the check that the chips still add up. Nothing in `engine/` uses the network or storage. The server uses it to decide what happens, and the app uses it to show which actions are legal.

Pots come from what each player has put in. The code sorts the players who are still in the hand by that amount, and each distinct amount closes one pot. Chips from folded players fill the pots they reach but never create a new one.

## Connections

A phone sends a small heartbeat every five seconds. Cloudflare answers it without waking the table, so an idle table costs little. If a phone hears nothing for 25 seconds, it reconnects, waiting up to eight seconds between attempts.

The service worker caches the app's files so that it opens quickly. It does not make the game work without a connection. A new version loads only after a player leaves the table screen.

## Changing what is stored

A table can be weeks old, so a new version must be able to open one saved by an older version. When you add a field to `RoomState`, give it a value in `withDefaults` in `worker/room.ts`, and extend the test "opens a room that an earlier version saved". Phones can also run an older copy of the app for a while, so do not rename or remove a field that the app reads.

A deploy restarts every open table at once, set by `code_update_strategy` in `wrangler.jsonc`. The table loads its last saved state, and the phones reconnect by themselves.

## Code map

| Path          | Contents                                                            |
| ------------- | ------------------------------------------------------------------- |
| `engine/`     | Poker rules: seats, betting, pots, undo, review of the night        |
| `worker/`     | The server: routes and limits in `index.ts`, one table in `room.ts` |
| `shared/`     | Types and message validation used by the app and the server         |
| `src/home/`   | Create or join a table                                              |
| `src/room/`   | The table, betting controls, live connection, sounds                |
| `src/sheets/` | Panels: raise, showdown, ledger, menu, host controls, results       |
| `src/styles/` | All colors and sizes in `theme.css`, then one file for each area    |
| `tests/`      | A ten-player night and phone-sized browser tests                    |
