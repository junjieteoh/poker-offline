# Poker Offline

Play no-limit Texas Hold’em with a real deck. Your phones track bets, blinds, stacks and side pots.

**[Open the app](https://poker-offline.junjieteoh.workers.dev)** · 2–10 players · No account or install

You play in person. Each phone needs an internet connection. The chips have no cash value.

![Two phones at one table. Maya goes all in, Ace calls and the dealer awards Maya the pot.](docs/images/hand.gif)

## Play a hand

1. Start a table and share the QR code, link or room code. Each player picks their seat.
2. Deal the cards and tap **Cards dealt**. The app posts the blinds and prompts each player in turn.
3. Deal the flop, turn and river when prompted. At showdown, select the winner of each pot. The app never sees the cards.

Players can undo a bet or fold for five seconds. If you disconnect, reopen the table in the same browser to recover your seat. Clearing site data loses the seat.

## Run locally

Use Node.js 22.19 or newer.

```bash
git clone https://github.com/junjieteoh/poker-offline.git
cd poker-offline
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. Use a separate browser profile for each additional player.

## Tests

- `npm test` checks the game rules and the server. The [payout test](engine/payouts.test.ts) plays 1,000 seeded hands. At each showdown it counts chips individually and compares every player’s final stack with the [engine’s result](engine/pots.ts).
- The [server tests](worker/room.test.ts) check that a repeated action takes effect once, even after a restart.
- `npm run test:e2e` plays games in Chromium. Run `npx playwright install chromium` first.

## Host your own table

Each table runs in a Cloudflare Durable Object with its own SQLite database. To deploy from a Cloudflare account, replace `poker-offline.junjieteoh.workers.dev` in [`public/_headers`](public/_headers) and [`index.html`](index.html) with your address. Run `npx wrangler login`, then `npm run deploy`.

[Architecture](docs/architecture.md) · [Reliability](docs/reliability.md) · [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
