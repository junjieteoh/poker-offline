import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import type { HandState, RoomSettings, RoomState } from '../shared/types'
import { addGuest, applyCommand, buildPots, createRoomState, legalActions, roomChipBalance } from './game'

const settings: RoomSettings = {
  smallBlind: 5,
  bigBlind: 10,
  ante: 0,
  defaultBuyIn: 1000,
  minBuyIn: 100,
  maxBuyIn: 5000,
  maxSeats: 10,
}

function room(playerCount = 2, overrides: Partial<RoomSettings> = {}) {
  let state = createRoomState({
    code: 'ABC234',
    hostId: 'host',
    hostName: 'Host',
    settings: { ...settings, ...overrides },
  })
  for (let index = 1; index < playerCount; index += 1) {
    const id = `p${index}`
    state = addGuest(state, id, `Player ${index}`)
    state = applyCommand(state, id, { type: 'take-seat', seat: index })
  }
  state.dealerSeat = 9
  return state
}

function begin(state: RoomState) {
  state = applyCommand(state, 'host', { type: 'new-hand' })
  return applyCommand(state, 'host', { type: 'cards-dealt' })
}

describe('poker game engine', () => {
  it('uses the correct heads-up blinds and action order', () => {
    const state = begin(room(2))
    expect(state.hand?.dealerPlayerId).toBe('host')
    expect(state.hand?.smallBlindPlayerId).toBe('host')
    expect(state.hand?.bigBlindPlayerId).toBe('p1')
    expect(state.hand?.actorPlayerId).toBe('host')
    expect(state.players.find((player) => player.id === 'host')?.stack).toBe(995)
    expect(state.players.find((player) => player.id === 'p1')?.stack).toBe(990)
  })

  it('gives the big blind its option and advances physical streets', () => {
    let state = begin(room(2))
    state = applyCommand(state, 'host', { type: 'call' })
    expect(state.hand?.actorPlayerId).toBe('p1')
    expect(legalActions(state, 'p1')?.canCheck).toBe(true)
    state = applyCommand(state, 'p1', { type: 'check' })
    expect(state.phase).toBe('await-flop')
    expect(state.hand?.pots.reduce((sum, pot) => sum + pot.amount, 0)).toBe(20)
    state = applyCommand(state, 'host', { type: 'street-dealt' })
    expect(state.phase).toBe('flop')
    expect(state.hand?.actorPlayerId).toBe('p1')
  })

  it('returns an unmatched wager before awarding a fold', () => {
    let state = begin(room(2))
    state = applyCommand(state, 'host', { type: 'all-in' })
    state = applyCommand(state, 'p1', { type: 'fold' })
    expect(state.phase).toBe('hand-complete')
    expect(state.players.find((player) => player.id === 'host')?.stack).toBe(1010)
    expect(state.players.find((player) => player.id === 'p1')?.stack).toBe(990)
    expect(roomChipBalance(state).balanced).toBe(true)
  })

  it('builds and awards unequal all-in side pots', () => {
    let state = room(3)
    const stacks: Record<string, number> = { host: 100, p1: 200, p2: 300 }
    state.players.forEach((player) => {
      player.stack = stacks[player.id]
      player.buyIn = stacks[player.id]
    })
    state = begin(state)
    state = applyCommand(state, 'host', { type: 'all-in' })
    state = applyCommand(state, 'p1', { type: 'all-in' })
    state = applyCommand(state, 'p2', { type: 'call' })
    expect(state.phase).toBe('runout')
    expect(state.hand?.pots.map((pot) => pot.amount)).toEqual([300, 200])
    state = applyCommand(state, 'host', { type: 'runout-complete' })
    state = applyCommand(state, 'host', {
      type: 'award-pots',
      awards: [
        { potIndex: 0, winnerIds: ['host'] },
        { potIndex: 1, winnerIds: ['p2'] },
      ],
    })
    expect(state.players.find((player) => player.id === 'host')?.stack).toBe(300)
    expect(state.players.find((player) => player.id === 'p1')?.stack).toBe(0)
    expect(state.players.find((player) => player.id === 'p2')?.stack).toBe(300)
    expect(roomChipBalance(state).balanced).toBe(true)
  })

  it('posts antes as dead money rather than live preflop bets', () => {
    const state = begin(room(3, { ante: 2 }))
    expect(state.hand?.totalContributions.host).toBe(2)
    expect(state.hand?.streetContributions.host).toBe(0)
    expect(state.hand?.totalContributions.p1).toBe(7)
    expect(state.hand?.streetContributions.p1).toBe(5)
    expect(state.hand?.currentBet).toBe(10)
  })

  it('adds an approved mid-hand rebuy when the hand ends, so the player can leave', () => {
    let state = begin(room(2))
    state = applyCommand(state, 'p1', { type: 'request-rebuy', amount: 1000 })
    state = applyCommand(state, 'host', { type: 'approve-rebuy', playerId: 'p1' })
    expect(state.players[1]).toMatchObject({ stack: 990, queuedRebuy: 1000 })
    state = applyCommand(state, 'host', { type: 'fold' })
    expect(state.players[1]).toMatchObject({ stack: 2005, buyIn: 2000, queuedRebuy: 0 })
    state = applyCommand(state, 'p1', { type: 'leave-seat' })
    expect(state.players[1]).toMatchObject({ stack: 0, cashOut: 2005 })
    expect(roomChipBalance(state).balanced).toBe(true)
  })

  it('does not reopen betting after a short all-in raise', () => {
    let state = room(4)
    const smallBlind = state.players.find((player) => player.id === 'p1')!
    smallBlind.stack = 15
    smallBlind.buyIn = 15
    state = begin(state)
    state = applyCommand(state, 'p3', { type: 'call' })
    state = applyCommand(state, 'host', { type: 'call' })
    state = applyCommand(state, 'p1', { type: 'all-in' })
    state = applyCommand(state, 'p2', { type: 'call' })
    const action = legalActions(state, 'p3')
    expect(action?.toCall).toBe(5)
    expect(action?.canRaise).toBe(false)
  })

  it('awards an odd split chip to the first winner clockwise from the dealer', () => {
    let state = begin(room(3, { ante: 1 }))
    state = applyCommand(state, 'host', { type: 'call' })
    state = applyCommand(state, 'p1', { type: 'call' })
    state = applyCommand(state, 'p2', { type: 'check' })
    for (let street = 0; street < 3; street += 1) {
      state = applyCommand(state, 'host', { type: 'street-dealt' })
      state = applyCommand(state, 'p1', { type: 'check' })
      state = applyCommand(state, 'p2', { type: 'check' })
      state = applyCommand(state, 'host', { type: 'check' })
    }
    expect(state.phase).toBe('showdown')
    expect(state.hand?.pots[0].amount).toBe(33)
    state = applyCommand(state, 'host', {
      type: 'award-pots',
      awards: [{ potIndex: 0, winnerIds: ['host', 'p1'] }],
    })
    expect(state.players.find((player) => player.id === 'host')?.stack).toBe(1005)
    expect(state.players.find((player) => player.id === 'p1')?.stack).toBe(1006)
    expect(roomChipBalance(state).balanced).toBe(true)
  })
})

describe('pot construction properties', () => {
  it('conserves every committed chip and excludes folded players', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 5000 }), { minLength: 2, maxLength: 10 }),
        fc.array(fc.boolean(), { minLength: 2, maxLength: 10 }),
        (rawContributions, rawFolded) => {
          const max = Math.max(...rawContributions)
          const contributions = [max, ...rawContributions.slice(1)]
          const ids = contributions.map((_, index) => `p${index}`)
          const folded = ids.slice(1).filter((_, index) => rawFolded[index + 1] ?? false)
          const hand = {
            totalContributions: Object.fromEntries(ids.map((id, index) => [id, contributions[index]])),
            foldedPlayerIds: folded,
          } as HandState
          const pots = buildPots(hand)
          expect(pots.reduce((sum, pot) => sum + pot.amount, 0)).toBe(
            contributions.reduce((sum, value) => sum + value, 0),
          )
          expect(pots.every((pot) => pot.eligiblePlayerIds.every((id) => !folded.includes(id)))).toBe(true)
        },
      ),
      { numRuns: 1000 },
    )
  })

  it('keeps one pot when the small blind folds and nobody is all-in', () => {
    let state = begin(room(3))
    state = applyCommand(state, 'host', { type: 'call' })
    state = applyCommand(state, 'p1', { type: 'fold' })
    state = applyCommand(state, 'p2', { type: 'check' })
    expect(state.hand?.pots).toEqual([{ amount: 25, eligiblePlayerIds: ['host', 'p2'] }])
  })

  it('never asks a player to call when a short all-in blind is already covered', () => {
    let state = room(3, { ante: 10 })
    const blind = state.players.find((player) => player.id === 'p2')!
    blind.stack = blind.buyIn = 1
    state = applyCommand(begin(state), 'host', { type: 'fold' })
    expect(state.phase).toBe('runout')
    expect(state.hand?.pots).toEqual([
      { amount: 3, eligiblePlayerIds: ['p1', 'p2'] },
      { amount: 18, eligiblePlayerIds: ['p1'] },
    ])
    expect(roomChipBalance(state).balanced).toBe(true)
  })
})
