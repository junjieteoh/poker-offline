import { describe, expect, it } from 'vitest'
import { addGuest, applyCommand, createRoomState, roomChipBalance, nextHandStatus } from './game'
import type { RoomState } from '../shared/types'

function room() {
  let state = createRoomState({
    code: 'ABC234',
    hostId: 'host',
    hostName: 'Host',
    settings: {
      smallBlind: 5,
      bigBlind: 10,
      ante: 0,
      defaultBuyIn: 1000,
      minBuyIn: 100,
      maxBuyIn: 5000,
      maxSeats: 10,
    },
  })
  state = addGuest(state, 'guest', 'Guest')
  state = applyCommand(state, 'guest', { type: 'take-seat', seat: 1 })
  state.players.forEach((p) => {
    p.connected = true
  })
  state.dealerSeat = 9
  return state
}
function completed() {
  let state = room()
  state = applyCommand(state, 'host', { type: 'new-hand' })
  state = applyCommand(state, 'host', { type: 'cards-dealt' })
  return applyCommand(state, 'host', { type: 'fold' })
}
function net(state: RoomState) {
  return state.players.reduce((sum, p) => sum + p.cashOut + p.stack - p.buyIn, 0)
}

describe('session lifecycle', () => {
  it('reviews, confirms and closes with chip conservation and immutable results', () => {
    let state = applyCommand(completed(), 'host', { type: 'begin-review' })
    expect(() => applyCommand(state, 'host', { type: 'new-hand' })).toThrow(/review/i)
    expect(() => applyCommand(state, 'host', { type: 'end-session' })).toThrow(/confirm/)
    state = applyCommand(state, 'host', { type: 'confirm-result' })
    state = applyCommand(state, 'guest', { type: 'confirm-result' })
    state = applyCommand(state, 'host', { type: 'end-session' })
    expect(state.phase).toBe('closed')
    expect(state.players.every((p) => p.seat === null && p.stack === 0)).toBe(true)
    expect(roomChipBalance(state).balanced).toBe(true)
    expect(net(state)).toBe(0)
    expect(() => applyCommand(state, 'host', { type: 'take-seat', seat: 0 })).toThrow(/closed/)
    expect(() => addGuest(state, 'late', 'Late')).toThrow(/ending/)
  })
  it('requires a visible explanation when closing unconfirmed results', () => {
    let state = applyCommand(room(), 'host', { type: 'begin-review' })
    expect(() => applyCommand(state, 'host', { type: 'end-session', reason: 'ok' })).toThrow()
    state = applyCommand(state, 'host', {
      type: 'end-session',
      reason: 'Guest confirmed in person before leaving.',
    })
    expect(state.events.at(-1)?.message).toContain('Unconfirmed: Host, Guest')
    expect(state.events.at(-1)?.message).toContain('confirmed in person')
  })
  it('prevents ending an active hand or skipping pending rebuy decisions', () => {
    const active = applyCommand(room(), 'host', { type: 'new-hand' })
    expect(() => applyCommand(active, 'host', { type: 'begin-review' })).toThrow(/Finish/)
    const requested = applyCommand(room(), 'guest', { type: 'request-rebuy', amount: 500 })
    expect(() => applyCommand(requested, 'host', { type: 'begin-review' })).toThrow(/rebuys/)
    const resolved = applyCommand(requested, 'host', { type: 'reject-rebuy', playerId: 'guest' })
    expect(applyCommand(resolved, 'host', { type: 'begin-review' }).phase).toBe('reviewing')
  })
  it('accounts for approved queued rebuys before final review', () => {
    let state = applyCommand(room(), 'host', { type: 'new-hand' })
    state = applyCommand(state, 'guest', { type: 'request-rebuy', amount: 500 })
    state = applyCommand(state, 'host', { type: 'approve-rebuy', playerId: 'guest' })
    state = applyCommand(state, 'host', { type: 'cards-dealt' })
    state = applyCommand(state, 'host', { type: 'fold' })
    state = applyCommand(state, 'host', { type: 'begin-review' })
    expect(state.players.find((p) => p.id === 'guest')?.buyIn).toBe(1500)
    expect(state.players.find((p) => p.id === 'guest')?.queuedRebuy).toBe(0)
    expect(roomChipBalance(state).balanced).toBe(true)
  })
  it('corrects chips transparently and invalidates previous confirmations', () => {
    let state = applyCommand(completed(), 'host', { type: 'begin-review' })
    state = applyCommand(state, 'guest', { type: 'confirm-result' })
    state = applyCommand(state, 'host', {
      type: 'correct-chips',
      fromPlayerId: 'guest',
      toPlayerId: 'host',
      amount: 10,
      reason: 'We agreed to correct the last pot.',
    })
    expect(state.review?.confirmedPlayerIds).toEqual([])
    expect(net(state)).toBe(0)
    expect(state.events.at(-1)?.message).toContain('10 from Guest to Host')
    expect(roomChipBalance(state).balanced).toBe(true)
  })
  it('rejects overdraws, self-transfers and non-host corrections', () => {
    const state = room()
    const command = {
      type: 'correct-chips' as const,
      fromPlayerId: 'guest',
      toPlayerId: 'host',
      amount: 10,
      reason: 'Correct an agreed mistaken award.',
    }
    expect(() => applyCommand(state, 'guest', command)).toThrow(/host/)
    expect(() => applyCommand(state, 'host', { ...command, amount: 2000 })).toThrow(/stack/)
    expect(() => applyCommand(state, 'host', { ...command, toPlayerId: 'guest' })).toThrow(/different/)
  })
  it('keeps completed-hand balances correct while paused', () => {
    const state = applyCommand(completed(), 'host', { type: 'pause' })
    expect(roomChipBalance(state).livePot).toBe(0)
    expect(roomChipBalance(state).balanced).toBe(true)
  })
  it('keeps a live pot accounted for while paused', () => {
    const state = applyCommand(applyCommand(room(), 'host', { type: 'new-hand' }), 'host', { type: 'pause' })
    expect(roomChipBalance(state).livePot).toBe(15)
    expect(roomChipBalance(state).balanced).toBe(true)
  })
  it('transfers host permissions including while paused', () => {
    let state = applyCommand(room(), 'host', { type: 'pause' })
    state = applyCommand(state, 'host', { type: 'transfer-host', playerId: 'guest' })
    expect(state.players.filter((p) => p.isHost).map((p) => p.id)).toEqual(['guest'])
    expect(() => applyCommand(state, 'host', { type: 'resume' })).toThrow(/host/)
    expect(applyCommand(state, 'guest', { type: 'resume' }).phase).toBe('waiting')
  })
  it('only permits recovery after a host has been disconnected for one minute', () => {
    let state = room()
    expect(() => applyCommand(state, 'guest', { type: 'claim-host' })).toThrow(/one minute/)
    state.players[0].connected = false
    state.players[0].disconnectedAt = Date.now() - 1000
    expect(() => applyCommand(state, 'guest', { type: 'claim-host' })).toThrow(/one minute/)
    state.players[0].disconnectedAt = Date.now() - 61000
    state = applyCommand(state, 'guest', { type: 'claim-host' })
    expect(state.hostPlayerId).toBe('guest')
  })
  it('requires a host explanation for a disconnected player fold', () => {
    let state = applyCommand(room(), 'host', { type: 'new-hand' })
    state = applyCommand(state, 'host', { type: 'cards-dealt' })
    state = applyCommand(state, 'host', { type: 'call' })
    expect(() =>
      applyCommand(state, 'host', {
        type: 'host-fold',
        playerId: 'guest',
        reason: 'Guest agreed to fold in person.',
      }),
    ).toThrow(/disconnected/)
    state.players[1].connected = false
    state = applyCommand(state, 'host', {
      type: 'host-fold',
      playerId: 'guest',
      reason: 'Guest agreed to fold in person.',
    })
    expect(state.phase).toBe('hand-complete')
    expect(state.events.at(-1)?.actorId).toBe('host')
    expect(roomChipBalance(state).balanced).toBe(true)
  })
  it('resuming from review clears old confirmations', () => {
    let state = applyCommand(room(), 'host', { type: 'begin-review' })
    state = applyCommand(state, 'host', { type: 'confirm-result' })
    state = applyCommand(state, 'host', { type: 'cancel-review' })
    expect(state.phase).toBe('waiting')
    expect(state.review).toBeNull()
  })
  it('cannot cash out with an unresolved rebuy', () => {
    const state = applyCommand(room(), 'guest', { type: 'request-rebuy', amount: 500 })
    expect(() => applyCommand(state, 'guest', { type: 'leave-seat' })).toThrow(/rebuy/)
  })
})

describe('next-hand readiness', () => {
  it.each([
    [2000, 2000],
    [2040, 1960],
  ])('starts another hand after an all-in split with stacks %i/%i', (hostStack, guestStack) => {
    let state = room()
    state.players[0].stack = state.players[0].buyIn = hostStack
    state.players[1].stack = state.players[1].buyIn = guestStack
    for (let round = 0; round < 3; round++) {
      state = applyCommand(state, 'host', { type: 'new-hand' })
      state = applyCommand(state, 'host', { type: 'cards-dealt' })
      const actor = state.hand!.actorPlayerId!
      state = applyCommand(state, actor, { type: 'all-in' })
      state = applyCommand(state, state.hand!.actorPlayerId!, { type: 'call' })
      state = applyCommand(state, 'host', { type: 'runout-complete' })
      state = applyCommand(state, 'host', {
        type: 'award-pots',
        awards: state.hand!.pots.map((pot, potIndex) => ({ potIndex, winnerIds: pot.eligiblePlayerIds })),
      })
      expect(state.players.map((p) => p.stack)).toEqual([hostStack, guestStack])
      expect(roomChipBalance(state).balanced).toBe(true)
      expect(nextHandStatus(state, 'host').canStart).toBe(true)
    }
    expect(applyCommand(state, 'host', { type: 'new-hand' }).phase).toBe('preparing')
  })

  it('does not offer a new hand when a funded player queued sitting out', () => {
    let state = room()
    state = applyCommand(state, 'host', { type: 'new-hand' })
    state = applyCommand(state, 'host', { type: 'cards-dealt' })
    state = applyCommand(state, 'guest', { type: 'sit-out-next' })
    state = applyCommand(state, 'host', { type: 'fold' })
    expect(state.players.every((p) => p.stack > 0)).toBe(true)
    expect(nextHandStatus(state, 'host').canStart).toBe(false)
    expect(nextHandStatus(state, 'host').reason).toContain('Guest is sitting out')
    expect(nextHandStatus(state, 'guest').canReturn).toBe(true)
    expect(() => applyCommand(state, 'host', { type: 'new-hand' })).toThrow(/Guest: sitting out/)
    state = applyCommand(state, 'guest', { type: 'return-next' })
    expect(nextHandStatus(state, 'host').canStart).toBe(true)
    expect(applyCommand(state, 'host', { type: 'new-hand' }).phase).toBe('preparing')
  })
  it('counts approved queued chips and a queued return in the next hand', () => {
    const state = completed()
    const guest = state.players[1]
    guest.stack = 0
    guest.queuedRebuy = 1000
    guest.sittingOut = true
    guest.returnNext = true
    expect(nextHandStatus(state, 'host').canStart).toBe(true)
    expect(applyCommand(state, 'host', { type: 'new-hand' }).phase).toBe('preparing')
  })
  it('lets a sitting-out host deal for two other ready players', () => {
    let state = addGuest(room(), 'third', 'Third')
    state = applyCommand(state, 'third', { type: 'take-seat', seat: 2 })
    state = applyCommand(state, 'host', { type: 'sit-out-next' })
    expect(nextHandStatus(state, 'host').canStart).toBe(true)
    expect(nextHandStatus(state, 'host').canReturn).toBe(true)
    expect(applyCommand(state, 'host', { type: 'new-hand' }).hand?.participantIds).toEqual(['guest', 'third'])
  })
})

describe('forced all-in blinds', () => {
  it('still asks the small blind to call when the big blind is all-in', () => {
    let state = room()
    state.players[1].stack = state.players[1].buyIn = 10
    state = applyCommand(state, 'host', { type: 'new-hand' })
    state = applyCommand(state, 'host', { type: 'cards-dealt' })
    expect(state.phase).toBe('preflop')
    expect(state.hand?.actorPlayerId).toBe('host')
    expect(() => applyCommand(state, 'host', { type: 'raise', to: 20 })).toThrow(/Everyone else is all-in/)
    state = applyCommand(state, 'host', { type: 'call' })
    expect(state.phase).toBe('runout')
    expect(state.hand?.pots.reduce((sum, p) => sum + p.amount, 0)).toBe(20)
    expect(roomChipBalance(state).balanced).toBe(true)
  })
  it('refunds an unmatched big blind before running out a short small-blind all-in', () => {
    let state = room()
    state.players[0].stack = state.players[0].buyIn = 3
    state = applyCommand(state, 'host', { type: 'new-hand' })
    state = applyCommand(state, 'host', { type: 'cards-dealt' })
    expect(state.phase).toBe('runout')
    expect(state.players[1].stack).toBe(997)
    expect(state.hand?.pots.reduce((sum, p) => sum + p.amount, 0)).toBe(6)
    expect(roomChipBalance(state).balanced).toBe(true)
  })
})
