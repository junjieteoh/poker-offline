import { describe, expect, it } from 'vitest'
import { addGuest, applyCommand, createRoomState } from '../../engine/game'
import { newShove } from './use-all-in'

function shortStackTable() {
  let room = createRoomState({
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
  room = addGuest(room, 'guest', 'Guest')
  room = applyCommand(room, 'guest', { type: 'take-seat', seat: 1 })
  room.players[1].stack = room.players[1].buyIn = 200
  room.dealerSeat = 9
  return applyCommand(applyCommand(room, 'host', { type: 'new-hand' }), 'host', { type: 'cards-dealt' })
}

describe('all-in feedback', () => {
  it('recognizes a short call even when an uncalled excess is returned immediately', () => {
    const before = shortStackTable()
    const raised = applyCommand(before, 'host', { type: 'all-in' })
    const called = applyCommand(raised, 'guest', { type: 'call' })
    expect(called.hand?.actions.at(-1)?.type).toBe('refund')
    expect(newShove(before, raised)?.playerId).toBe('host')
    expect(newShove(raised, called)?.playerId).toBe('guest')
  })

  it('ignores normal calls, initial sync, duplicate snapshots, skipped sequences and undo', () => {
    const before = shortStackTable()
    const raised = applyCommand(before, 'host', { type: 'all-in' })
    expect(newShove(before, applyCommand(before, 'host', { type: 'call' }))).toBeUndefined()
    expect(newShove(null, raised)).toBeUndefined()
    expect(newShove(raised, structuredClone(raised))).toBeUndefined()
    expect(newShove(before, { ...raised, sequence: before.sequence + 2 })).toBeUndefined()
    expect(newShove(raised, { ...before, sequence: raised.sequence + 1 })).toBeUndefined()
  })
})
