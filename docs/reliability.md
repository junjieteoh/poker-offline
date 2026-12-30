# Reliability and limits

This page lists what the app protects against, the limits it applies, and what nobody has tested. The app is for a group of friends who trust each other with a room code. The chips have no value.

## Room access

- A new room is open to anyone with the code. Starting the first hand locks it, and the host can open it again from **Table menu**.
- A locked room rejects new people. Players who already joined can still reconnect.
- The server deletes a room after 30 days without activity, including its history and tokens. Export the ledger to keep a copy.
- A token lives in one browser. Clearing the site data loses the seat, and there is no way to recover it.
- Locking a room does not remove someone who already joined.

## Limits

| Limit                             | Value                            |
| --------------------------------- | -------------------------------- |
| Rooms created                     | 10 a minute for each IP address  |
| Join requests                     | 30 a minute for each IP address  |
| Other API requests                | 240 a minute for each IP address |
| Messages from one player          | 30 in 10 seconds                 |
| Open connections for one player   | 3                                |
| Request body                      | 4 KiB                            |
| WebSocket message                 | 8 KiB                            |
| People in a room, with spectators | 30                               |
| Seats                             | 10                               |

Cloudflare counts the limits for each IP address separately in each location, so they are approximate. They are not a spending cap.

Cloudflare's own quota applies to all rooms together. Each action, join, connection and disconnection writes one row, and the [free plan](https://developers.cloudflare.com/durable-objects/platform/pricing/) allows 100,000 rows a day. If the rooms use up that quota, they stop working until it resets at 00:00 UTC.

## What happens when something fails

| Failure                                 | Result                                                             |
| --------------------------------------- | ------------------------------------------------------------------ |
| A player taps twice, or a reply is lost | The server applies the command once                                |
| Two players act at the same time        | One action succeeds, and the other player sees the updated table   |
| Saving fails                            | The server confirms nothing and keeps the previous table           |
| The server restarts                     | The room loads its last saved table                                |
| A phone disconnects                     | The seat and the stack stay, and the phone reconnects by itself    |
| The host disconnects                    | One minute after the server notices, a seated player can take over |
| The chip total would change             | The server rejects the action                                      |

The tests in `worker/` cover saving, repeats, restarts and lost connections in Cloudflare's own runtime. The tests in `engine/` cover taking over as host and the chip total. The browser tests in `tests/` cover reconnecting by itself.

A room keeps the last 100 lines of its history. It is not a permanent record.

## Your data

- A room stores nicknames, chips, history and the players' secret tokens. It asks for no name, email address or payment details.
- Everyone in a room sees its nicknames, chips and history.
- The server uses the IP address of each request to apply the limits above. It does not store it, and its logs hold only errors.
- Cloudflare keeps a recovery history of each room's database for 30 days, so a deleted room can remain there for a while.

## Web protections

- The server rejects browser requests that come from another site.
- Tokens travel in headers. The server rejects a token in a URL.
- Static pages set a content security policy and block framing.
- API errors do not show internal details.

## Not tested

- Behavior on real iPhones and Android phones in the background, including alerts
- Large numbers of rooms at once, or a deliberate attack on the service
- An outage of a Cloudflare region
- Restoring a room. Cloudflare can return its database to an earlier moment, but the app has no tool for that

Nobody outside the project has reviewed its security.
