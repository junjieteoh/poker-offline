# Poker Offline

[![CI](https://github.com/junjieteoh/poker-offline/actions/workflows/ci.yml/badge.svg)](https://github.com/junjieteoh/poker-offline/actions/workflows/ci.yml)

**Play poker with a real deck and no chips.** Everyone sits at the same table with physical cards. Each player's phone keeps their stack, and the app runs the blinds, the betting order, the pots and the side pots.

**[Open the app](https://poker-offline.junjieteoh.workers.dev)**. There is nothing to install and no account. All chips are virtual, and the app never handles money.

![Three phone screens: a five-player hand on the flop, the raise sheet, and the dealer choosing winners for a main pot and two side pots](docs/images/hand.png)

## How a hand works

1. One person creates a table and shares the link, the QR code or the six-character room code.
2. Everyone picks the seat that matches where they are sitting.
3. The dealer deals real cards and taps **Cards dealt**. The app posts the blinds and tells each player when to act.
4. Between betting rounds, the app asks the dealer to put out the flop, the turn and the river.
5. At showdown, the dealer taps who won each pot. The app never sees the cards, so it cannot rank the hands.

It plays No-Limit Texas Hold'em cash games for 2 to 10 players. It also handles the parts that slow down a home game:

- **All-ins.** Side pots, unmatched bets, split pots and the odd chip are worked out for you.
- **Mistakes.** A player has five seconds to undo their last action. The host can reverse the latest action or move chips, and everyone sees the reason.
- **Bad connections.** A phone that drops out or refreshes gets its seat and stack back.
- **The end of the night.** Each player confirms their result, and you can export the ledger as a CSV file.

## How it is built

```mermaid
flowchart LR
  A[Phones: React PWA] <-->|commands and snapshots over WebSocket| B[Cloudflare Worker]
  B <-->|one object per room| C[Durable Object]
  C --> D[Game engine: pure TypeScript]
  C <--> E[(SQLite storage)]
```

- **The server owns every chip.** A phone sends "raise to 120", never a new balance. One Durable Object per room checks each command, saves the result, and only then tells the phones.
- **A retry cannot bet twice.** Each command has an ID and the table version it was based on. If the reply gets lost, the phone sends the same command again and the server recognizes it.
- **The rules are plain functions.** [`engine/game.ts`](engine/game.ts) takes a table and a command and returns the next table. It has no network or storage code, so the tests can play thousands of hands in seconds.
- **The payouts are calculated twice.** [`engine/payouts.test.ts`](engine/payouts.test.ts) plays 1,000 random hands and works out each payout again with separate code. The approach found a bug that split one pot into two when a player folded.

[docs/architecture.md](docs/architecture.md) explains the design, and [docs/reliability.md](docs/reliability.md) lists the limits and failure cases.

## Run it locally

You need Node.js 22 or newer.

```bash
git clone https://github.com/junjieteoh/poker-offline.git
cd poker-offline
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. To play as several people on one computer, use a separate browser profile or a private window for each player.

## Test it

```bash
npm test                  # rules, payouts and server behavior
npm run typecheck
npm run format:check
```

The other checks use a running app. Start `npm run dev`, then run these in a second terminal:

```bash
export POKER_SMOKE_URL=http://127.0.0.1:5173
npm run smoke             # two players and one hand
npm run smoke:session     # a whole evening, with lost connections
npm run smoke:hardening   # ten players and an all-in split pot
npx playwright install chromium
npm run test:browser      # two phone-sized browsers
```

## Deploy your own

The app runs on Cloudflare Workers.

1. In [`public/_headers`](public/_headers) and [`index.html`](index.html), replace `poker-offline.junjieteoh.workers.dev` with your address.
2. Run `npx wrangler login`.
3. Run `npm run deploy`.

## Limits

- Every phone needs an internet connection. "Offline" means that you play in person.
- There are no tournaments, antes, straddles or other poker variants.
- Your seat belongs to the browser you joined with. If you clear its data or change phones, you lose the seat.
- The automated browser tests use Chromium. Safari on a real iPhone is not part of them.

## License

[MIT](LICENSE)
