# Live Poker Companion — Product Specification v0.2

Status: Practical build specification  
Working name: **Poker Offline**  
Core mode: **physical cards, virtual chips**

## 1. Product thesis

Create a simple web app that lets friends at the same physical table play poker with a real deck of cards while the website manages every chip-related task:

- stacks and buy-ins;
- blinds, antes, dealer position, and action order;
- bets, raises, calls, folds, all-ins, pots, and side pots;
- manual showdown awards;
- rebuys, cash-outs, session history, and settlement totals.

The experience should feel like Poker Now with the cards removed. This is a private utility for friends, so the priority is reliable gameplay and familiar controls rather than differentiation, monetization, or a large public product.

## 2. The defining constraint

The app never deals, records, scans, or evaluates cards.

Players deal hole cards and community cards from a physical deck. The app only needs to know which betting street the table is on and who receives each pot. It therefore cannot automatically determine the winner at showdown.

This is not merely a session ledger. Players make their poker actions in the app, so stacks and pots remain correct automatically.

The only required physical poker equipment is a deck of cards. Dealer position, blinds, player stacks, bets, and pots are all represented by the app; no physical chips or dealer button are required.

## 3. Assumptions to validate

The proposed MVP assumes:

1. Every player has a phone and uses their own device.
2. Cards are physical; chips are entirely virtual.
3. The table is in one physical location, but internet access is available.
4. The first supported format is 2–10 player No-Limit Texas Hold'em cash games.
5. The app tracks play-money units and does not hold, transfer, or process real money.

If the app must work without internet, that is a separate technical requirement. It would need a host-authoritative local/P2P mode and should be planned after the server-backed MVP is stable.

## 4. Product principles

### Start in under one minute

No download and no required account. A host creates a table, shares a QR code or link, and players join with a nickname.

### One obvious next action

The current player sees a large action rail. Everyone else sees whose turn it is. The physical dealer sees a single prompt when a board card must be dealt.

### The app is the chip source of truth

Every chip movement is server-authoritative, validated, and stored in an append-only event log. Double taps, stale requests, and reconnects must never duplicate an action.

### Mistakes are recoverable and visible

Routine mistakes can be undone safely. Every correction is visible to the table and remains in the audit history.

### The phone should not take over poker night

Players should look at one large prompt, tap once or twice, and return attention to the physical table. No card graphics, casino clutter, chat, avatars, or unnecessary animation in the MVP.

### Build the useful version first

This does not need public matchmaking, subscriptions, clubs, social features, or a marketing system. It needs one dependable private room that works well for a group of friends.

### High UX is part of correctness

The app is not complete when the poker engine merely works. It is complete when first-time players can use it during a real game without explanation, hesitation, or repeated host assistance.

## 4.1 UX quality bar

### Glanceable from the table

- A player can identify whose turn it is, the amount to call, the total pot, and their remaining stack in under one second.
- The active player is communicated with position, outline, motion, and text—not color alone.
- Chip amounts use consistent formatting and never jump between units unexpectedly.
- Secondary information stays hidden until requested.

### Designed for one thumb

- Primary controls live in the lower third of the phone screen.
- Fold, Check/Call, and Bet/Raise are large, separated, and never change positions during a hand.
- Common actions take one tap. A quick-sized raise takes at most two taps.
- Destructive controls are never adjacent to the most common action.
- Touch targets are at least 48×48 px with generous spacing.

### No ambiguous confirmations

- Buttons state the exact result: **Call 40**, **Raise to 120**, **All-in 860**, or **Award 1,240 to Maya**.
- Never use a generic **OK** or **Confirm** when a poker action can be named.
- The raise sheet previews the player's remaining stack, new total contribution, and resulting pot.
- Disabled actions explain why when tapped or focused.

### Fast number entry

- Bet/raise opens with legal minimum and maximum already known.
- Quick sizes include Min, 1/2 Pot, 3/4 Pot, Pot, and All-in when legal.
- The numeric keypad uses the table's chip-unit precision.
- The slider is optional assistance, not the only way to choose an amount.
- Invalid amounts are corrected inline without dismissing the sheet or losing input.

### Calm waiting states

- A player who is not acting sees **Waiting for Alex** rather than disabled betting controls.
- The physical dealer sees one unmistakable task: **Deal flop**, **Deal turn**, **Deal river**, or **Choose winner**.
- No full-screen interruption appears on every phone when only the dealer needs to act.
- Animations are brief, functional, and never delay the next action.

### Immediate feedback

- A successful action responds visually within 100 ms on the acting device, then reconciles with authoritative server state.
- A submitted action shows a short locked state so it cannot be double-tapped.
- Optional sound and haptic feedback distinguish “your turn,” “action accepted,” and “attention needed.”
- Sound and haptics can be disabled independently.

### Mistake-friendly

- Show a three-second **Undo Fold/Call/Check** affordance when no later player has acted.
- Before awarding a showdown, display the pot, selected winner or winners, and exact amounts.
- Host corrections explain what will change before applying it.
- Error messages use plain language and offer the next action; never expose server terminology.

### Connection confidence

- Connection state is small while healthy and prominent only when degraded.
- During a disconnect, the player can still see the last confirmed table state.
- Reconnection happens automatically without leaving the table.
- If an action's status is uncertain, the UI says **Checking whether your action was received** and prevents a duplicate submission.

### First-game onboarding

- The create flow uses sensible defaults and hides advanced options.
- Joining requires only nickname, seat, and buy-in request.
- Contextual tips appear only the first time an unfamiliar control is needed.
- A host can start a demo hand with fake players before inviting friends.
- No tutorial is required before joining a real room.

### Responsive table presentation

- Portrait phones prioritize the player's seat, pot, active player, and action rail.
- Landscape tablets and desktops show the full oval table and ledger access.
- Seat positions remain spatially stable across updates.
- The player's own seat is always oriented at the bottom of their screen without changing actual dealer order.

### Accessibility

- WCAG AA contrast for all text and actionable controls.
- State is never conveyed by color alone.
- Supports browser text scaling without clipping chip amounts or action labels.
- Reduced-motion mode removes nonessential movement.
- Keyboard navigation works on desktop.
- Screen-reader labels include action and amount, such as **Call 40 chips**.

### UX release gates

Before release, run at least three complete six-player sessions on real phones around one table. The build fails UX review if:

- a new player needs verbal help for a normal action;
- any player submits the wrong action because a control moved or was ambiguous;
- the dealer is unsure when to deal or how to award a pot;
- the host must repair normal game state manually;
- phones need repeated refreshing;
- an all-in or side-pot resolution takes more than 20 seconds after winners are known.

## 5. Roles and permissions

| Role | Abilities |
|---|---|
| Host | Configure table, approve buy-ins/rebuys, seat or remove players, pause/resume, correct state, end session, export ledger |
| Dealer controller | Start a hand, confirm flop/turn/river was physically dealt, assign showdown winners |
| Player | Choose a seat, request chips, act on their turn, view table/log/ledger, leave or rejoin |
| Spectator | View table state and public log; cannot act |

The host may delegate the dealer-controller role. By default, the dealer controller follows the physical dealer button so the person dealing the cards receives street and showdown prompts.

## 6. Core user journey

### Create a table

The fast create form asks only for:

- nickname;
- small blind and big blind;
- default buy-in;

Advanced settings are collapsed and contain optional ante, minimum/maximum buy-in, table size, approval rules, and action timer. Defaults are 10 seats, no ante, no timer, and automatic approval for the default buy-in. The host lands in the room immediately and sees a share link, room code, and QR code.

### Join and sit

1. Player scans QR code or opens link.
2. Player enters a nickname; account creation is optional.
3. Player taps an empty seat.
4. Player accepts the default buy-in and receives a stack immediately.
5. Only custom buy-ins, out-of-range amounts, and later rebuys require host approval.

Returning players recover their identity from a secure device token. The host can issue a recovery code when a player changes devices.

Nicknames must be unique within a room. Before the first hand, the app chooses the first dealer randomly unless the host selects one. Players can choose **Sit out next hand** or **Return next hand** at any time; participation changes only between hands.

### Play a hand

1. Dealer taps **New hand** before dealing physical cards.
2. The app freezes the participating seats, advances the virtual dealer button, posts blinds/antes, and shows exactly who should receive cards.
3. The dealer physically deals to those players and taps **Cards dealt**.
4. The app activates the correct preflop player.
5. Players act from their own phones: Fold, Check, Call, Bet/Raise, or All-in.
6. When a betting round closes, the app pauses on **Deal the flop**, **Deal the turn**, or **Deal the river**.
7. The dealer places the physical board cards and taps **Flop dealt**, **Turn dealt**, or **River dealt**.
8. The next betting round begins.
9. If every player but one folds, the app returns any unmatched wager and awards the pots automatically.
10. If two or more players remain after river betting, the app enters manual showdown.

When all remaining players are all-in and no more betting is possible, the app shows one **Run out the board** task. The dealer deals all remaining physical streets, then taps **Choose winners**. It does not interrupt the table with a separate confirmation for each street when nobody has another decision.

### Award a showdown

The default screen should make the common case one tap:

- show the main pot and every side pot;
- show only players eligible for each pot;
- let the dealer select one winner or multiple tied winners;
- provide **Same winner for all pots** when valid;
- split tied pots automatically;
- award an odd chip according to a displayed house rule;
- present a final confirmation summary before chips move.

After confirmation, all devices animate the award briefly, show updated stacks, and offer **Undo award** until the next hand begins.

### End the session

The host taps **End session**, reviews the conservation check, and confirms. The app displays:

- total buy-ins and add-ons;
- ending stack/cash-out for every player;
- net result for every player;
- a zero-sum check;
- an optional minimal-transfer settlement plan;
- CSV export and shareable read-only summary.

The app never moves money or links a payment account in the MVP.

## 7. Hand state machine

```mermaid
stateDiagram-v2
    [*] --> Waiting
    Waiting --> Preparing: Dealer starts new hand
    Preparing --> Preflop: Dealer confirms cards dealt
    Preflop --> Awarded: All but one fold
    Preflop --> AwaitFlop: Betting closes
    AwaitFlop --> Flop: Dealer confirms physical flop
    Flop --> Awarded: All but one fold
    Flop --> AwaitTurn: Betting closes
    AwaitTurn --> Turn: Dealer confirms physical turn
    Turn --> Awarded: All but one fold
    Turn --> AwaitRiver: Betting closes
    AwaitRiver --> River: Dealer confirms physical river
    River --> Awarded: All but one fold
    River --> Showdown: Betting closes
    Showdown --> Awarded: Dealer assigns every pot
    Awarded --> Waiting: Hand finalized
```

If all remaining players are all-in, the app enters a single runout task, then goes to showdown after the dealer confirms the remaining physical board has been dealt.

## 8. Table screen

### Shared table area

- Original oval-table presentation inspired by familiar online poker layouts.
- Seats show nickname, remaining stack, current-street contribution, and status.
- Dealer, small blind, and big blind markers are unmistakable.
- The virtual dealer button and physical deal order are shown before every hand, so no physical dealer-button token is needed.
- Active player receives a high-contrast outline and turn indicator.
- Center shows total pot, side-pot count, street name, and the physical-dealer prompt.
- No hole-card or community-card slots are rendered.

### Player action rail

When it is the player's turn:

- **Fold** on the left;
- **Check** or **Call N** in the center;
- **Bet/Raise** on the right;
- quick sizes above the primary actions: minimum, 1/2 pot, 3/4 pot, pot, all-in;
- numeric amount entry and slider behind the Bet/Raise control;
- the final button always states the resulting action, such as **Raise to 120**, never merely **Confirm**.

The Fold button must never occupy the same screen position as the confirmation button for a raise.

### Persistent controls

- Log / Ledger
- Pause
- Table settings
- Connection status
- Help

While seated, the app may request a screen wake lock so the current-turn and dealer prompts remain visible. Failure or denial must not block play.

Host-only corrections live in a separate menu to prevent accidental use.

## 9. Poker and accounting rules for MVP

### Betting engine

- No-Limit Texas Hold'em only.
- Correct heads-up dealer/blind/action rules.
- Table-stakes betting.
- Minimum opening bet is one big blind unless the player is all-in for less.
- Minimum raise follows the size of the previous full bet or raise.
- Short all-ins do not reopen betting unless the cumulative action meets the configured house rule.
- Calls are capped at the player's remaining stack.
- Side pots are generated automatically from committed amounts.
- A blind or ante may put a short-stacked player all-in for less than the required amount.
- The big blind retains its option when preflop action returns without a full raise.
- Any portion of the final wager that no opponent matched is returned automatically before pots are constructed.
- Rebuys, cash-outs, seat changes, and sit-in/sit-out changes are applied only between hands. Requests made during a hand are visibly queued.

### Pot eligibility

Folded players' committed chips remain in the pots but they are never eligible to win. Every side pot stores its exact eligible-player set. A showdown cannot be finalized until every pot has one or more valid winners.

### Split and odd-chip rule

For tied winners, divide each pot equally in whole chip units. The default odd chip goes to the first winning player clockwise from the dealer button. The rule is shown before the session and can later become configurable.

### Ledger formula

For each player:

`Net = prior cash-outs + current stack - approved buy-ins and add-ons`

For the table:

`approved chips in = active stacks + live pots + completed cash-outs`

The second equation must always balance. If it does not, the host cannot silently close the session.

## 10. Trust, corrections, and recovery

### Append-only event log

Store every event with room sequence number, actor, timestamp, hand, and before/after values:

- join, sit, buy-in approval, rebuy, cash-out;
- hand start and blind/ante posting;
- every player action;
- street confirmation;
- pot construction and award;
- pause, resume, undo, and host correction.

Undo creates a compensating event rather than deleting history.

### Undo rules

- A player may undo their action for three seconds only if nobody has acted after them.
- A showdown award can be undone until the next hand begins.
- A host can rewind a later mistake, but the table sees a blocking correction banner and the exact actions being reversed.
- No hidden stack edits are allowed.

### Disconnects

- A disconnected player's seat and stack remain reserved.
- Rejoining restores the same state immediately.
- If action reaches a disconnected player, the table pauses by default.
- The host may choose **Check if legal, otherwise fold** or act on the player's behalf; the log names the host as actor.
- All client actions include an idempotency key so retries cannot double-submit.
- The app never queues a poker action while offline. It reconnects and confirms authoritative state before enabling action again.

### Host loss

The server remains authoritative if the host's phone disconnects. A nominated co-host can continue. If none exists, active players can elect a temporary host by majority vote after a short grace period.

## 11. Information architecture

1. Home: Create table / Join table
2. Create table
3. Join room and select seat
4. Live table
5. Bet/raise amount sheet
6. Dealer street prompt
7. Showdown award sheet
8. Log / Ledger tabs
9. Host controls and corrections
10. End-session summary

## 12. MVP scope

### Must ship

- Mobile-first responsive PWA; no install required.
- Guest room creation and QR/link join.
- 2–10 player NLHE cash game.
- Host-approved buy-ins and rebuys.
- Automatic dealer rotation, blinds, antes, and action order.
- Full betting engine with all-ins and side pots.
- Physical-street confirmations.
- Manual main/side-pot awards with split pots.
- Pause, safe undo, host correction, reconnection, and co-host.
- Live log and session ledger.
- End-session summary and CSV export.
- Dark and light accessible themes.

### Explicitly out of scope

- Digital cards, card scanning, or hand evaluation.
- Real-money custody, deposits, payments, or cash-out processing.
- Public games or matchmaking.
- Tournaments and blind schedules.
- Omaha or mixed games.
- Clubs, player rankings, chat, voice/video, hand replayer, or AI analysis.
- Cosmetic economy, avatars, reactions, or custom felt.
- Fully offline/P2P networking.

## 13. Optional additions after the core game works

### Next

- Straddles and missed-blind handling.
- Tournament mode and timed blind levels.
- One-device/pass-and-play mode.
- No-internet local/P2P mode.
- Bomb pots, double-board pots, and run-it-twice accounting.
- Recurring groups with saved rosters and history.

### Later

- Omaha and additional betting structures.
- TV/tablet spectator display.
- Optional action clock and time bank.
- Private clubs and long-term player analytics.

## 14. Quality bar and non-functional requirements

- A new six-player table can get from home screen to first hand in under 60 seconds.
- A normal check/call/fold action takes one tap.
- A bet or raise takes no more than two taps using a quick size.
- Table updates appear on other devices within 250 ms at p95 under normal connectivity.
- Reconnection restores an active seat within three seconds after network recovery.
- No chip-changing event may be applied twice.
- Every completed session passes the chip-conservation check.
- Primary actions meet WCAG AA contrast and have at least 48×48 px touch targets.
- The layout works from 320 px-wide phones through desktop and landscape tablets.

## 15. Acceptance scenarios

The MVP is not ready until automated and multiplayer tests cover:

1. Six guests join by QR, take seats, and start a hand.
2. A hand ends preflop by folds and awards automatically.
3. A checked street advances only after the dealer confirms the physical board.
4. Three unequal all-ins create the correct main pot and two side pots.
5. Different players win the main and side pots.
6. Two players tie and receive the correct split plus odd chip.
7. An unmatched all-in overbet is returned before the remaining pot is awarded.
8. A player with less than the blind is posted all-in correctly.
9. The big blind receives its legal option after a limped preflop round.
10. A short all-in does not incorrectly reopen betting for a player who already acted.
11. A double tap and a retried network request apply only once.
12. A player disconnects on their turn, rejoins, and resumes the same seat.
13. A mistaken action is undone with a visible compensating log event.
14. The host disconnects and a co-host continues the game.
15. A rebuy requested mid-hand is applied only after the hand ends.
16. Multiple rebuys and early departures produce a balanced final ledger.
17. Refreshing every device yields identical authoritative state.
18. An all-in runout reaches winner selection without redundant street prompts.
19. A two-player game posts heads-up blinds and uses the correct preflop and postflop action order.
20. A late join, sit-out request, seat change, and cash-out cannot alter a hand already in progress.
21. A host who closes the browser can recover host control without resetting the room.

## 16. Definition of done

- A host can open the site and create a room without signing up.
- Friends can join from Safari or Chrome using a link or QR code.
- Six friends can play a full physical-card session without touching physical chips.
- Betting, all-ins, side pots, split pots, rebuys, and cash-outs remain correct.
- A page refresh or brief disconnection does not lose the game.
- Everyone can inspect the same action log and final ledger.
- The app can be deployed at one stable web address and reused for future games.

## 17. Defaults for the first build

Unless changed during implementation, use these defaults:

1. The poker is in person, but phones may use the internet.
2. Every player uses their own phone.
3. Cards are physical and chips are entirely virtual.
4. The current physical dealer confirms streets and selects winners; the host can override.
5. The site uses play-money chip units and never handles payments.
6. No account is required; room and device tokens restore sessions.

## 18. Reference behavior

Poker Now is the interaction reference: no-download room creation, shareable links, a familiar oval table, clear turn controls, pacing controls, and a live ledger. In Poker Offline, card dealing and hand evaluation are removed and replaced by physical-dealer prompts and manual winner selection.

Sources:

- https://www.pokernow.com/
- https://www.pokernow.com/blog/session-ledger-buy-in-buy-out-summary
