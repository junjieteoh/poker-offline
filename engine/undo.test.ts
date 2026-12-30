import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRoomState, tableSettings } from './game'
import { addGuest } from './seats'
import { play, type Table } from './undo'

const REASON = 'The table agreed on this.'
const stacks = ({ state }: Table) => state.players.map((player) => player.stack)

function bettingTable() {
  const settings = tableSettings({ smallBlind: 5, bigBlind: 10, defaultBuyIn: 1000 })
  let table: Table = {
    state: addGuest(
      createRoomState({ code: 'ABC234', hostId: 'host', hostName: 'Host', settings }),
      'guest',
      'Guest',
    ),
  }
  table.state.dealerSeat = 9
  table = play(table, 'guest', { type: 'take-seat', seat: 1 })
  table = play(table, 'host', { type: 'new-hand' })
  return play(table, 'host', { type: 'cards-dealt' })
}

describe('taking back the last action', () => {
  afterEach(() => vi.useRealTimers())

  it('lets a player undo their own bet for five seconds, and nobody else', () => {
    vi.useFakeTimers()
    const before = bettingTable()
    const called = play(before, 'host', { type: 'call' })
    expect(() => play(called, 'guest', { type: 'undo-last-action' })).toThrow(/no longer/)

    vi.advanceTimersByTime(5000)
    const undone = play(called, 'host', { type: 'undo-last-action' })
    expect(stacks(undone)).toEqual(stacks(before))
    expect(undone.state.hand?.actorPlayerId).toBe('host')
    expect(undone.state.sequence).toBe(called.state.sequence + 1)
    expect(undone.state.events.at(-1)?.message).toBe('Host undid their last action.')
    expect(() => play(undone, 'host', { type: 'undo-last-action' })).toThrow(/no longer/)

    vi.advanceTimersByTime(1)
    expect(() => play(called, 'host', { type: 'undo-last-action' })).toThrow(/no longer/)
  })

  it('lets only the host reverse the last action later, with a reason, and keeps who is connected', () => {
    vi.useFakeTimers()
    const before = bettingTable()
    const folded = play(before, 'host', { type: 'fold' })
    vi.advanceTimersByTime(60_000)
    folded.state.players[1].connected = true
    expect(() => play(folded, 'guest', { type: 'host-rewind', reason: REASON })).toThrow(/host/)
    expect(() => play(folded, 'host', { type: 'host-rewind', reason: 'oops' })).toThrow(/Explain/)
    const reversed = play(folded, 'host', { type: 'host-rewind', reason: REASON })
    expect(stacks(reversed)).toEqual(stacks(before))
    expect(reversed.state.phase).toBe('preflop')
    expect(reversed.state.players[1].connected).toBe(true)
    expect(reversed.state.events.at(-1)?.message).toContain(REASON)
  })

  it('withdraws the offer once the table has moved on', () => {
    const folded = play(bettingTable(), 'host', { type: 'fold' })
    folded.state.joinsLocked = false
    expect(addGuest(folded.state, 'late', 'Late')).toMatchObject({ undo: null, correction: null })
    const dealt = play(folded, 'host', { type: 'new-hand' })
    expect(dealt.state).toMatchObject({ undo: null, correction: null })
    expect(() => play(dealt, 'host', { type: 'host-rewind', reason: REASON })).toThrow(/no longer/)
  })
})

it('refuses any action once the chips no longer add up', () => {
  const table = bettingTable()
  table.state.players[0].stack += 1
  expect(() => play(table, 'host', { type: 'call' })).toThrow(/safety check/)
})
