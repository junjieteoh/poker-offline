# Poker Offline

Live app: https://poker-offline.junjieteoh.workers.dev

Physical cards, virtual chips. Poker Offline is a private real-time web table for friends playing No-Limit Texas Hold'em together in person.

## What works

- Create a private room without an account.
- Invite friends with a room code, link, or QR code.
- Join from mobile Safari or Chrome and choose a seat.
- Automatic dealer rotation, blinds, antes, action order, legal calls, and minimum raises.
- Fold, check, call, raise, and all-in actions from each player's phone.
- Physical-card prompts for the dealer between streets.
- Automatic unmatched-bet returns, main pots, and side pots.
- Manual showdown winner selection, including ties and separate side-pot winners.
- Five-second undo for the player who made the last betting action.
- Rebuys, sitting out, reconnecting, pausing, cash-outs, action log, and live ledger.
- Downloadable CSV ledger and copyable final results in virtual chips.
- End-of-night review with individual confirmations, recorded host exceptions, and read-only closeout.
- Seat selection and changes that preserve physical clockwise order.
- Host transfer, timed recovery after host disconnection, and explicitly recorded disconnected-player folds.
- Host reversal of the latest action and chip-conserving corrections with visible explanations.
- Optional foreground turn sound/haptics, saved table settings, and a return-to-room shortcut.
- Persisted command retry across refresh/reconnection with exactly-once server application for retained command IDs; older retries are rejected by sequence validation.
- Service-worker updates wait until the player leaves the room screen.
- Installable PWA shell.

## Stack

- React, TypeScript, Vite
- Cloudflare Workers and one SQLite-backed Durable Object per room
- Native WebSockets with hibernation and automatic heartbeat responses
- Zod command validation
- Vitest and fast-check engine tests

The Durable Object is authoritative. Clients send commands, never stack totals. Each accepted command is validated, stored with an idempotency key and sequence number, then broadcast to every connected phone.

## Technical architecture

```mermaid
flowchart LR
  A[Player phones: React PWA] -->|Static files| B[Cloudflare asset hosting]
  A -->|Create / join / authenticated snapshot| C[Worker API router]
  A <-->|Authenticated WebSocket| C
  C <-->|Room code routes to one object| D[PokerRoom Durable Object]
  D --> E[Pure TypeScript game engine]
  D <-->|Transactional persistence| F[Room SQLite storage]
```

Each room has one authoritative Durable Object, shared by all its players. Rooms scale independently; there is no separate application server, external database, or polling service. Cards stay on the physical table, so the server does not shuffle, store hole cards, or evaluate poker hands. The host/dealer records showdown winners.

### Code map

| Location                             | Responsibility                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------------- |
| `src/App.tsx`                        | Home, room, table, betting controls, and sheets                                     |
| `src/session-panels.tsx`             | Session management, ledger, and results                                             |
| `src/use-room-connection.ts`         | Snapshot loading, WebSocket lifecycle, persisted pending command, retries           |
| `src/use-turn-alert.ts`              | Optional foreground sound and vibration                                             |
| `src/main.tsx`                       | React startup and deferred service-worker updates                                   |
| `src/styles.css`, `src/redesign.css` | Base styles and layered responsive design                                           |
| `shared/types.ts`                    | Room, player, hand, command, and message contracts                                  |
| `shared/protocol.ts`                 | Runtime Zod validation of client requests                                           |
| `engine/game.ts`                     | Command authorization, poker rules, pots, chip accounting, session lifecycle        |
| `worker/index.ts`                    | HTTP routing, sessions, room serialization, persistence, broadcasts, undo snapshots |
| `wrangler.jsonc`                     | Asset routes, Worker entry point, SQLite Durable Object binding and migration       |

### API and session identity

- `POST /api/rooms` creates a room and host session.
- `POST /api/rooms/:code/join` creates a guest session; taking a seat is a separate command.
- `GET /api/rooms/:code/snapshot` returns state with bearer-token authentication.
- `GET /api/rooms/:code/ws` upgrades an authenticated connection to WebSocket.

The browser retains its player identity/token locally so refreshing restores the same seat. The server stores player-to-token mappings separately from the public room state. Current clients send WebSocket credentials through the subprotocol header; query-token authentication is rejected. Treat tokens as credentials and exclude them from logs. A room code permits joining while unlocked. The first hand automatically locks joining; the host can lock or reopen it in Table menu. Existing authenticated players can reconnect while locked. There are no user accounts or cross-device identity recovery.

### Command lifecycle and consistency

1. A phone sends a typed command with a UUID `commandId` and `expectedSequence`; it never supplies authoritative chip balances.
2. The room validates session identity and the Zod message schema. Room handlers serialize through `blockConcurrencyWhile`.
3. Already-processed command IDs return the current snapshot without applying the action again. A mismatched sequence rejects the action and returns fresh state.
4. The game engine validates role, turn, phase, and amounts, then produces the next state.
5. A storage transaction writes the room record and event. Only after persistence succeeds does the server acknowledge and broadcast the full snapshot.

The browser permits one pending command and saves it to a local outbox before transmission. Reconnection retries the same ID. The server retains a bounded set of processed IDs; sequence checks reject stale retries after an ID ages out. This is duplicate protection, not an unbounded exactly-once delivery guarantee. Failed actions are shown to the player rather than silently reapplied with a new sequence.

### Persistence and gameplay

The `record` key contains current room state, private session mappings, recent processed commands, and an optional undo snapshot. Events are also written under sequence-prefixed `event:` keys. The latest 100 events travel with snapshots; the separately stored event history is bounded to the latest 1,000 sequence events, with legacy history pruned in batches. SQLite backs the Durable Object key-value storage API—there is no separate D1 database. Current state is loaded directly; events are not replayed to rebuild it.

Hands progress through preparation, betting streets, physical-card prompts, optional all-in runout, showdown, and completion. Pots support unequal contributions, ties, and unmatched-wager returns. Next-hand eligibility accounts for queued participation and approved rebuys. Session review freezes play, gathers confirmations, and produces a read-only closeout. Host exceptions and chip transfers require recorded explanations.

### Mobile connectivity and updates

WebSockets use `acceptWebSocket`, allowing hibernation between work. Each open phone sends an application heartbeat every five seconds; 25 seconds of silence closes the connection and triggers recovery. Reconnect delay increases up to eight seconds, and returning to the foreground checks connection health. Exact heartbeat messages receive automatic responses without waking the JavaScript handler.

The service worker caches the application shell, not a disconnected multiplayer game. Every phone needs internet for accepted actions. Available app updates wait until navigation away from a room. Sound/haptics are foreground features, not guaranteed background notifications.

### Capacity and operations

For eight phones open for four hours, the current heartbeat interval produces 23,040 incoming heartbeat messages. Assuming 1,000 accepted game commands, persistence adds roughly 2,000 key writes, plus joins and connection changes. These are code-derived workload estimates, not measured billing usage; hibernation, reconnections, other account projects, and provider metering affect the final totals. Check current [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) before planning capacity.

Cloudflare observability is enabled. Watch request errors, Durable Object duration, storage writes, and stored bytes. Full-state broadcasts and history retention are appropriate for small private tables but should be measured before broad public adoption. Rooms expire after 30 days without activity; active heartbeat traffic keeps a room alive. Edge request limits, per-player message limits, three-socket limits, and body-size limits are enforced. Billing alerts and an independent backup/restore workflow remain operational follow-ups. See [SECURITY_AND_RELIABILITY.md](./SECURITY_AND_RELIABILITY.md) for exact defaults and test coverage.

### Quality assessment and remaining work

The project has a solid small-app foundation: strict TypeScript, runtime input validation, a separate rules layer, authoritative server state, transactional writes, replay protection, and tests for chip conservation and session transitions. The suite covers 1,000 randomized complete hands, equal/unequal all-in splits, failure injection, replay races, room expiry, and access checks; integration smoke scripts cover real WebSocket sessions.

The app now includes automated mobile Chromium tests, an isolated ten-player integration script, and a CI workflow for tests, builds, and browser checks. Physical iOS/Android background behavior, distributed abuse/load testing, and independent security review remain outside the completed checks. The room-code invitation model is intended for trusted groups. Future maintenance should split the large `App.tsx` into feature components and consolidate the layered styles as UI work continues.

Passing tests establishes the behaviors covered by those tests; it does not certify all poker edge cases, mobile devices, or production failure modes.

## Local development

Node.js 22 or newer is required by the Cloudflare tooling (`.nvmrc` is provided).

```bash
npm ci
npm run poker
```

Open [poker.localhost](http://poker.localhost) on this Mac. The launcher uses Python 3 and Node, keeps Vite on 127.0.0.1, and reserves port 80 for this name while it runs. Stop it with Ctrl+C. If port 80 is busy or restricted, use `npm run dev` and open `http://127.0.0.1:5173`. Do not use sudo. The two origins have separate browser storage. Friends on other devices need the deployed app.

### All-in effects

When a confirmed bet or call uses the last chip, everyone at the table sees the hands push the stacks to the pot. Only the bettor hears the sound. Toggle **Table menu → Chip sound** on that device independently of turn alerts. Reduced motion keeps the seat label and skips the animation. The sound is synthesized locally and plays once per confirmed shove. Undo stops playback.

## Verification

```bash
export POKER_SMOKE_URL=http://127.0.0.1:5173
npm run typecheck
npm test
npm run smoke
npm run smoke:session
npm run smoke:hardening
npm run test:browser
npm run build
```

Run `npm run smoke` while the development server is active. It creates a room, connects two independent WebSocket players, starts a hand, completes and undoes an action, then verifies synchronization and chip conservation.

## Deploy

Authenticate Wrangler, then run:

```bash
npm run deploy
```

The Cloudflare configuration is in `wrangler.jsonc`. The first deployment creates the SQLite-backed `PokerRoom` Durable Object namespace. The public `workers.dev` route is enabled for the published app; preview URLs remain disabled. API paths always run through the Worker, while other paths serve the PWA. Room membership requires a room code and an independent player token. Internet access is required for every phone; “Offline” refers to the physical poker game, not disconnected multiplayer.

## Product reference

See [PRODUCT_SPEC.md](./PRODUCT_SPEC.md) for the complete gameplay, UX, and acceptance requirements.

## Session release checks

`POKER_SMOKE_URL` selects a test server for both smoke scripts. `smoke:session` defaults to port 5175 and checks lost-ack replay, duplicate prevention, reconnect, authorization, host transfer, chip correction, individual confirmations, and immutable closeout. These scripts create separate test rooms; they do not interact with existing tables. On Node 20, run scripts with `node --experimental-websocket`; Node 22+ supports WebSocket without the flag.

Phone layout and constrained-height sheets were checked in Chromium. Physical-device Safari/Android keyboard behavior and background alert delivery are not guaranteed; alerts are intended while the app is open. Keep the app visible when it is your turn.

## Security and reliability operations

See [SECURITY_AND_RELIABILITY.md](./SECURITY_AND_RELIABILITY.md) for room lifetime, limits, recovery instructions, test scenarios, and remaining limitations. The GitHub Actions workflow runs on push/PR once this repository is hosted on GitHub. Browser checks use Chromium; run `npx playwright install chromium` once, then point `POKER_SMOKE_URL` at your local server. For an installed Chrome instead, set `POKER_BROWSER_CHANNEL=chrome`.
