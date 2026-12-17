# Private club redesign

Reference: `concepts/private-club-v6.png`, generated with the built-in Image Gen tool.

Prompt brief: Complete desktop entry and mobile poker table for Poker Offline. Deep pine #102d26 canvas, ivory #f6f3e9 setup panel, lime #d8ef87 actions. Editorial serif headline “Good friends. Real cards. Great poker.” Three setup steps, create/join form, nickname, blinds, starting stack, stack depth summary. Mobile room with invitations, opposite heads-up seats, readable pot and betting controls. Physical cards remain outside the app; all controls remain native HTML.

## Implementation and design comparison

The reference and final Chromium screenshots were directly inspected with view_image. Desktop checked at 1440×1000; mobile at 390×844 and compact at 360×640. The concept is a combined 1629×965 board, so the app was checked at practical screen viewports instead of reproducing the board's two-screen composition.

| Comparison | Result / intentional adaptation |
| --- | --- |
| Palette | Pine canvas, ivory setup surface and lime actions faithfully implemented; removed forest background and black/gold treatments. |
| Typography | Large editorial serif headline and sheet titles; deliberate sans-serif sizing on fields, stacks and controls. |
| Layout | Open desktop text column with three steps and a single setup panel. Mobile stacks the form below the heading and omits the redundant steps. |
| Copy | Main headline, supporting copy, steps, form title, mode labels, CTA and footer match the reference brief. Additional native field hint retained to clarify virtual chips. Room data uses actual maxSeats=10, connection state and hand number rather than the concept's invented values. |
| Controls | Form inputs grouped side by side for blinds, rather than the reference's right-aligned rows. Existing raise presets, exact input and slider preserved. |
| Table | Opposite heads-up seating implemented. Native CSS felt and DOM chip values intentionally replace the concept's decorative cards and chip art: this app tracks real physical cards and must not imply a digital deal. |
| Spacing and responsiveness | Mobile action controls remain readable and reachable. Full table gets separate ten-seat mobile coordinates. Compact rooms use a minimum usable height with document scrolling rather than clipping controls. |
| Accessibility | Escape dismissal, dialog focus containment and focus restoration; visible focus styles, numeric form validity and pressed states for create/join. |

No material visual issues remain in the inspected entry, heads-up, invite and raise screens. Fidelity is to the reference's design system with the intentional functional adaptations above, rather than a pixel-exact clone of generated artwork.

## Verification

- Production build and TypeScript: passed.
- Existing engine and bet-sizing suite: 11 tests passed.
- Local multiplayer smoke: passed (join, seating, dealing, fold, undo, replay, chip conservation).
- In-app Browser: create, guest join, seat, start, cards dealt, raise and pot preset verified.
- Chromium fallback used for screenshot inspection because in-app Browser screenshots incorrectly scaled content into a black canvas.
- Browser end-to-end check: create, join in independent context, take seat, first deal, open raise sheet, close, fold, hand completion.
- Escape dismisses dialog and restores focus to Invite friends; no horizontal overflow at 360px.
- QA screenshots/scripts are temporary and are removed after inspection. Concept is retained as the durable visual reference.

- Full ten-player mobile table inspected; bottom seat moved upward to keep its contribution and status clear of the control dock. Final TypeScript check passed.

## Mobile-first refinement

- Setup uses compact typography and collapsible table settings with a live blinds/stack summary. The create button is visible without scrolling at 360×640 with default settings.
- Room uses the dynamic viewport height and safe-area insets. Only the table scrolls when more vertical space is needed; betting actions and footer remain visible. Ten-player tables preserve legible seats through independent scrolling.
- Phone landscape places the action panel beside the table. Compact heads-up layouts remove duplicate phase/turn labels to protect pot and seat spacing.
- Inputs are at least 16px on phones, with numeric keyboards where appropriate. Exact bet entry allows natural typing before clamping on blur; Enter dismisses editing.
- Sheets track the Visual Viewport height and offset, keep their header accessible, and scroll internally. Primary actions stay within reach. Touch targets and the raise slider were enlarged.
- Checked 320×568, 360×640, 390×844, 430×932, and 844×390 in Chromium. Betting buttons remained inside every viewport and no horizontal overflow was detected. Verified create, settings edits, join, seating, dealing, raising UI, fold, and full ten-player independent scrolling.
- In-app Browser checked mobile entry semantics. Chromium supplied screenshot QA due to the previously observed in-app screenshot scaling issue. A 360×340 viewport verified constrained-height sheets; physical iOS/Android keyboard and safe-area behavior still require device testing.
- Existing palette and component system retained; this is a responsive refinement of the prior reference, not a new visual concept.


## Poker-night lifecycle release

Added direct join, remembered settings/room, seat management, optional foreground turn alerts, pending-action feedback, precise added-versus-total bet copy, recovery, host transfer, recorded corrections, final-result review and closed-session summaries. New panels extend the existing pine/ivory/lime visual system with 48px controls, native selects, numbered seat buttons, readable ledger rows, and accessible scrolling dialogs. Shared confirmations are cleared by corrections. Closing without all confirmations requires an explicit, recorded explanation.

Verified the new seats, raise, review, and final-results screens with Chromium screenshots and view_image at 390×844 and 320×568. Reviewed layout, typography, copy, contrast, spacing, touch targets, and scrolling. No material issues remained in the inspected screens. Existing concept remains the reference for the visual system; these functional screens intentionally extend it.

Validation: 24 unit/property tests; production build; separate-client integration smoke including identical command replay after reconnect; two-mobile-browser flow covering direct join, seats, sound preference, betting, outage/refresh recovery, host transfer, individual result confirmations, closed results, and returning to the saved room. No browser page errors. The client now keeps tokens out of its request URLs and defers PWA updates during a room session.

Published to https://poker-offline.junjieteoh.workers.dev on 2026-09-06. Public page verified in the in-app browser. Live isolated-room integration check passed: reconnect/replay, authorization, host correction and transfer, individual review, closed results, and chip conservation. Deployment version: 62130885-8c0c-4abd-9798-091060e81555. Previous version for operational reference: 61a681c1-7ca7-4b84-a09d-2bdaa05ab07f.
