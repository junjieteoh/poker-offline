# Contributing

Bug reports and small fixes are welcome. For a new feature, check the [roadmap](ROADMAP.md) and open an issue first so that we can agree on it before you write code.

## Report a wrong pot or payout

Include these details, which are enough to replay the hand:

- the blinds, and each player's stack at the start of the hand
- the seats, and who was the dealer
- every action in order
- what the app did, and what you expected

## Send a change

1. Run `npm ci`.
2. Make the change. For a rules bug, first add a test to `engine/game.test.ts` that fails.
3. Run `npm run format`, `npm run lint`, `npm run typecheck` and `npm test`.
4. If you changed the app or the server, also run `npm run test:e2e`. It needs `npx playwright install chromium` once.
5. Open a pull request. The same checks run there.

Every color, text size and corner comes from `src/styles/theme.css`, and a test checks that. If you change how something looks, add a picture to the pull request.

Rules belong in `engine/`, which must not import from `src/` or `worker/`. [docs/architecture.md](docs/architecture.md) has a map of the code, and says what to do when you change what a room stores.
