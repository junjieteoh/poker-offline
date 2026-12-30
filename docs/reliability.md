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

Cloudflare's own quota applies to all rooms together. Each accepted action writes three rows, and the [free plan](https://developers.cloudflare.com/durable-objects/platform/pricing/) allows 100,000 rows a day. If the rooms use up that quota, they stop working until it resets at 00:00 UTC.

## What happens when something fails

| Failure                                 | Result                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------- |
| A player taps twice, or a reply is lost | The server applies the command once                                    |
| Two players act at the same time        | One action succeeds, and the other player sees the updated table       |
| Saving fails                            | The server confirms nothing and keeps the previous table               |
| The server restarts                     | The room loads its last saved table                                    |
| A phone disconnects                     | The seat and the stack stay, and the phone reconnects by itself        |
| The host disconnects                    | After one minute, a connected player with a seat can take over hosting |
| The chip total would change             | The server rejects the action                                          |

`worker/hardening.test.ts` covers these cases with a simulated Durable Object. The scripts in `scripts/` repeat the main ones over real WebSockets.

The room stores its latest 1,000 events, and phones receive the latest 100. The history is not a backup.

## Web protections

- The server rejects browser requests that come from another site.
- Tokens travel in headers. The server rejects a token in a URL.
- Static pages set a content security policy and block framing.
- API errors do not show internal details.

## Not tested

- Behavior on real iPhones and Android phones in the background, including alerts
- Large numbers of rooms at once, or a deliberate attack on the service
- An outage of a Cloudflare region
- Restoring a room from a backup, because there are no backups

Nobody outside the project has reviewed its security.
