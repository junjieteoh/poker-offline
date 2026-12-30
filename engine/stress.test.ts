import { it, expect } from 'vitest'
import fc from 'fast-check'
import { addGuest, applyCommand, createRoomState, legalActions, roomChipBalance } from './game'
import type { GameCommand } from '../shared/types'

it('completes 1000 randomized 2–10 player hands without losing chips or getting stuck', () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 50, max: 5000 }), { minLength: 2, maxLength: 10 }),
      fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 100, maxLength: 100 }),
      (stacks, choices) => {
        let state = createRoomState({
          code: 'ABC234',
          hostId: 'p0',
          hostName: 'Host',
          settings: {
            smallBlind: 5,
            bigBlind: 10,
            ante: 1,
            defaultBuyIn: 1000,
            minBuyIn: 10,
            maxBuyIn: 10000,
            maxSeats: 10,
          },
        })
        for (let i = 1; i < stacks.length; i++) {
          state = addGuest(state, `p${i}`, `Player ${i}`)
          state = applyCommand(state, `p${i}`, { type: 'take-seat', seat: i })
        }
        state.players.forEach((p, i) => {
          p.stack = p.buyIn = stacks[i]
        })
        state.dealerSeat = 9
        state = applyCommand(state, 'p0', { type: 'new-hand' })
        let step = 0
        while (state.phase !== 'hand-complete' && step < 500) {
          const n = choices[step++ % choices.length]
          let command: GameCommand,
            actor = 'p0'
          if (state.phase === 'preparing') command = { type: 'cards-dealt' }
          else if (state.phase.startsWith('await-')) command = { type: 'street-dealt' }
          else if (state.phase === 'runout') command = { type: 'runout-complete' }
          else if (state.phase === 'showdown')
            command = {
              type: 'award-pots',
              awards: state.hand!.pots.map((p, potIndex) => ({
                potIndex,
                winnerIds:
                  n % 2 ? p.eligiblePlayerIds : [p.eligiblePlayerIds[n % p.eligiblePlayerIds.length]],
              })),
            }
          else {
            actor = state.hand!.actorPlayerId!
            const legal = legalActions(state, actor)!
            expect(legal).not.toBeNull()
            command =
              n < 15
                ? { type: 'fold' }
                : n < 35 && legal.canRaise
                  ? { type: 'all-in' }
                  : n < 55 && legal.canRaise
                    ? { type: 'raise', to: legal.minimumRaiseTo! }
                    : legal.canCheck
                      ? { type: 'check' }
                      : { type: 'call' }
          }
          state = applyCommand(state, actor, command)
          expect(
            roomChipBalance(state).balanced,
            JSON.stringify({ phase: state.phase, hand: state.hand, balance: roomChipBalance(state) }),
          ).toBe(true)
          expect(state.players.every((p) => Number.isSafeInteger(p.stack) && p.stack >= 0)).toBe(true)
        }
        expect(state.phase).toBe('hand-complete')
      },
    ),
    {
      numRuns: 1000,
      seed: 20260906,
      endOnFailure: true,
      examples: [
        [
          [50, 50, 50, 50, 50, 50, 50, 61, 50, 61],
          [0, 35, 0, 55, 0, 35, 0, 55, 35, 15, 0, 0, 0, 55, 35, 0, 55, ...Array(83).fill(0)],
        ],
      ],
    },
  )
}, 30000)
