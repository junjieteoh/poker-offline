# Security and reliability

Implemented and checked on 2026-09-06. This is a small-group physical-poker companion with virtual chips, not an account-based financial service. Tests establish the scenarios below, not a guarantee against every failure or attack.

## Room access and lifetime

- Rooms start open so invited friends can join by code or QR. Starting the first hand locks new joins automatically. The host can lock or reopen joining in Table menu, including while paused. A locked room rejects new identities; existing player tokens still reconnect.
- Existing rooms are migrated to locked if a hand already exists. Their seats, stacks, and sessions are preserved.
- Accepted commands, authenticated WebSocket connections, and disconnects extend expiry to 30 days from that activity. At expiry, recent automatic heartbeat traffic also renews the room. A pause, closed laptop, or temporary internet loss does not reset chips or immediately delete anything.
- No activity for 30 days means automatic deletion of the room record, session tokens, command cache, and stored history. Room expiry also invalidates the saved phone credentials. Existing rooms receive a full 30-day grace period on first access after this update; dormant legacy objects are migrated when they next wake.
- The current expiry date and policy are visible in Table menu. Export the ledger/results for a permanent copy. Leaving the screen preserves the seat; cashing out is a different action.
- Tokens live in browser local storage. Clearing site data or switching browsers/devices loses that identity; there is no identity-recovery or arbitrary session-revocation UI. Keep room codes within your trusted group. Locking does not evict someone who already joined.

## Local development

Use `npm run poker` on macOS. The alias forwards HTTP and WebSocket requests for poker.localhost only. Darwin may report `*:80` because it requires a wildcard bind for unprivileged low ports. The launcher binds that socket to the lo0 interface first, checks the interface, and rejects connections unless both endpoints are 127.0.0.1. No persistent service, hosts-file entry, or certificate is installed. The fallback `npm run dev` uses 127.0.0.1 only. Local development disables cross-origin resource sharing and excludes Worker state, local secrets, and test traces from Vite file serving.

The lockfile overrides Workbox's glob dependency to pick up security fixes. Verify the precache output with `npm run build` when updating Workbox. Remove the override when its native range includes the patched release.

## Abuse controls

| Boundary                                  | Default                                                            |
| ----------------------------------------- | ------------------------------------------------------------------ |
| Create-room requests                      | 10/minute per IP at the Cloudflare location                        |
| Join requests                             | 30/minute per IP at the Cloudflare location                        |
| Other API requests / WebSocket handshakes | 240/minute per IP at the Cloudflare location                       |
| Non-auto-response WebSocket messages      | 30 per 10 seconds across a player's attached sockets               |
| Concurrent open sockets                   | 3 per player                                                       |
| HTTP JSON body                            | 4 KiB, checked while reading                                       |
| WebSocket message                         | 8 KiB, checked before JSON parsing                                 |
| Room identities                           | 30, including spectators                                           |
| Physical seats                            | 10                                                                 |
| Award input                               | At most 10 pots and 10 winners per pot; bounded identifier lengths |

Rate-limit responses include HTTP 429, a one-minute Retry-After, and a readable message. Native edge counters are approximate/location-local, not a strict global quota or spending cap. Reconnecting replaces socket-local message windows; the edge handshake limit adds a separate bound. Exact automatic heartbeat responses avoid JavaScript work but are not an application-level global flood detector.

Cross-origin browser requests are rejected. Non-browser clients still need credentials and are subject to limits; Origin is not authentication. Snapshots require a bearer token, and WebSockets use token subprotocols. URL query tokens are rejected. Tokens are never part of broadcast room state. Static assets set CSP, anti-framing, no-referrer, and content-type headers. API responses are non-cacheable and do not expose internal exception details.

## State safety

- One authoritative Durable Object serializes room mutations. Commands validate identity, role, phase, turn, and amounts on the server.
- A command UUID and expected sequence protect against duplicate taps, stale actions, and lost acknowledgements. Duplicate protection persists across object restarts. The retained ID cache is bounded; older commands still fail stale-sequence checks.
- The server validates chip conservation and non-negative safe integer balances before committing a command. An invariant failure rejects the command and preserves the prior state.
- State and history writes share a transaction; acknowledgement follows persistence. Storage failures restore in-memory state and return a matching command rejection.
- A phone stores one pending command before sending it. Reconnect retransmits that ID. Stale snapshots are ignored. An invalid command response includes its bounded command ID, preventing a permanently pending action.
- Automatic ping/pong preserves hibernation. Phones check every five seconds and reconnect after 25 seconds without a response. Retry backoff caps at eight seconds.
- Hosting can be recovered by a connected seated player after the host has been disconnected for 60 seconds. The UI timer updates automatically. The host can start hands for other funded players while personally sitting out or busted.
- Stored event history keeps the latest 1,000 sequence events; legacy excess is pruned in batches of 100 per accepted event. Snapshots contain the latest 100 events. The event log is not a complete forever audit archive or a backup.

## Repeatable checks

Use Node 22+ and a local server. These scripts create isolated test rooms and must not be pointed at a production room's credentials.

```sh
npm ci
npm test
npm run build
npm run dev -- --port 5176
# In another terminal:
export POKER_SMOKE_URL=http://127.0.0.1:5176
npm run smoke
npm run smoke:session
npm run smoke:hardening
npx playwright install chromium
npm run test:browser
npm audit
```

| Scenario                                                                  | Check                                                                                |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1,000 randomized complete hands with 2–10 players                         | Fixed-seed property test; balance and non-negative stacks checked after every action |
| 1,000 randomized contribution/fold combinations                           | Pot-construction property test                                                       |
| Equal and unequal all-in splits followed by new hands                     | Engine regression and real WebSocket integration                                     |
| Lone player versus all-in opponents; short all-in blinds                  | Engine regressions; no extra dry-side-pot action and required blind call preserved   |
| 100 same-ID deliveries across restarts                                    | Serialized Durable Object test harness; one accepted state transition                |
| Simultaneous conflicting taps                                             | Same expected sequence; one succeeds, the other gets current state                   |
| Storage write failure                                                     | Injected failure; no acknowledgement or chip mutation; retry succeeds                |
| Server restart                                                            | Harness reloads persisted state and reconciles socket presence                       |
| Unauthorized snapshot, URL token, non-host room unlock                    | Rejection tests; tokens absent from snapshots                                        |
| Invalid JSON/commands, oversized bodies, message flood                    | Controlled unit/harness tests; unaffected player can continue                        |
| 30-day expiry and active heartbeat exemption                              | Clock-controlled alarm tests; records and credentials deleted together               |
| Ten connected players, all-in split, reconnect, new hand                  | `smoke:hardening` against real local WebSockets                                      |
| Two phone-sized browsers, refresh, offline/online, participation recovery | Playwright Chromium test, with traces on failure                                     |

The harness simulates storage failure, restart, and clock advancement. It does not reproduce Cloudflare regional outages, all runtime scheduling behavior, or physical device background suspension. Integration and browser checks complement rather than replace those tests. CI is checked in; its hosted execution depends on pushing the repository to GitHub.

## Recovery and release procedure

1. For a stalled phone, restore internet and reopen the same room in the same browser. Avoid clearing site data: it contains the player token and pending command.
2. Read the specific blocker shown: sitting out, needing chips, waiting for another player, or waiting for the host. A seated player marked sitting out can choose Return to play.
3. If the host leaves, wait one minute and use Seats & host controls → Host → Recover hosting. A returning host does not silently override the new host.
4. Corrections require the host and a visible explanation. Review the ledger before changing anything. Never reset a table to work around a connection problem.
5. Before releasing, run the checks above. Deploy with `npm run deploy` using Node 22+. Verify a separate test room after publication. Existing players receive app updates when they leave the room screen; backend protections apply on the server.
6. Keep deployment rollback available for code regressions. A code rollback is not a database restore, and must remain compatible with stored room fields. No independent automatic backup or restoration service has been configured.

## Remaining boundaries

This release has not had a third-party penetration test, distributed denial-of-service test, physical iOS/Android test matrix, regional-failure drill, or measured maximum-capacity load test. No paid plan, billing alert, or provider spending cap was enabled. Public promotion should be accompanied by monitoring, stricter invitation controls if needed, and measured load testing. Review current [Cloudflare rate-limit semantics](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) and [Durable Object lifecycle behavior](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/) when changing these controls.

## Verification record — 2026-09-06

- Production deployment: `449abca0-3154-41cd-be35-5981605dd1c6` at the existing workers.dev URL.
- TypeScript/production build passed; all 49 Vitest tests passed, including the seeded gameplay and pot-construction properties.
- All three WebSocket smoke suites passed locally. The ten-player hardening suite also passed against the public deployment.
- The two-phone Chromium browser test passed locally and against the public deployment (refresh, offline/online, sit-out recovery, room locking, next hand, and no horizontal overflow at 390×844).
- Production response headers were checked for CSP (including explicit same-host WSS), anti-framing, no-referrer, and nosniff.
- `npm install` after the compatible Cloudflare tooling upgrades completed its dependency audit with zero known vulnerabilities. This describes the registry audit at verification time, not a permanent vulnerability guarantee.
- No production player room was used for test actions. Real-player browser update flows were not forced; players can leave the room screen and refresh Home to receive the updated app shell.
