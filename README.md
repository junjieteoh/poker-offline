# Poker Offline

[![CI](https://github.com/junjieteoh/poker-offline/actions/workflows/ci.yml/badge.svg)](https://github.com/junjieteoh/poker-offline/actions/workflows/ci.yml)

Play poker with a real deck and no chips. Your phones keep the stacks and run the blinds, the turns, the pots and the side pots.

**[Open the app](https://poker-offline.junjieteoh.workers.dev)** (free, with no install and no account; the chips are never worth money)

![Two phones at the same table: Ace deals, Maya goes all-in, Ace calls, and Ace picks Maya as the winner](docs/images/hand.gif)

Most poker apps deal the cards too, so everyone ends up looking at a phone. Here the deck stays real, and the app does only the part nobody enjoys: counting chips and working out side pots.

## How a hand works

1. One person creates a table and shares the link, the QR code or the room code. Everyone takes the seat where they really sit.
2. The dealer deals real cards and taps **Cards dealt**. The app posts the blinds and tells each player when to act.
3. After each round of betting, the app asks the dealer for the flop, the turn and the river.
4. At showdown, the dealer taps who won each pot. The app never sees the cards.

It plays No-Limit Texas Hold'em cash games for 2 to 10 players, and helps when a night gets messy:

- **All-ins:** it works out side pots, split pots, uncalled bets and the odd chip.
- **Mistakes:** you can take back a bet or a fold for five seconds. The host can reverse the last action or move chips, and everyone sees the reason.
- **Bad signal:** a phone that drops out gets its seat and its stack back.
- **Going home:** everyone confirms their result, and you can download the ledger.

"Offline" means that you play in person. Every phone needs an internet connection.

## Run it yourself

You need Node.js 22.19 or newer.

```bash
git clone https://github.com/junjieteoh/poker-offline.git
cd poker-offline
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. Use a private window for each extra player.

`npm test` checks the rules and the server. `npm run test:e2e` plays whole games in a browser. Run `npx playwright install chromium` once before it.

To put your own copy online, you need a free Cloudflare account:

1. Replace `poker-offline.junjieteoh.workers.dev` with your address in [`public/_headers`](public/_headers) and [`index.html`](index.html).
2. Run `npx wrangler login`, then `npm run deploy`.

## How it is built

The app is React. The server is a Cloudflare Worker with one [Durable Object](https://developers.cloudflare.com/durable-objects/) for each table: a small program with its own private SQLite database. Both are TypeScript.

- **The server owns the chips.** A phone sends "raise to 120", never a new balance. The table checks the action, saves it, and then tells every phone.
- **A lost reply cannot bet twice.** Every action has an ID, so a phone can safely send it again.
- **The rules know nothing about the network or the database.** They live in [`engine/`](engine), where a test can play thousands of hands in seconds.
- **The payouts have a second opinion.** A [test](engine/payouts.test.ts) plays 1,000 random hands and works out each payout again in a different way, one chip at a time.

[Architecture](docs/architecture.md) explains the design and what the database holds. [Reliability](docs/reliability.md) lists the limits, what happens when something fails, and what nobody has tested yet.

## Contributing

The [roadmap](ROADMAP.md) says what comes next and what is not planned. Bug reports are welcome, above all for a wrong pot. [CONTRIBUTING.md](CONTRIBUTING.md) says what to include and how to send a fix.

[MIT license](LICENSE)
