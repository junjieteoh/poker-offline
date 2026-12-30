import { expect, it } from 'vitest'
import { addGuest, applyCommand, createRoomState, legalActions, roomChipBalance } from './game'
import type { GameCommand, RoomState } from '../shared/types'

// Plays random hands, then works out every payout again from the chips each player put in.
// This calculation shares no code with buildPots, so a mistake in one shows up against the other.

const HANDS = 1000

function randomFrom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function dealTable(random: () => number) {
  const below = (n: number) => Math.floor(random() * n)
  const bigBlind = [2, 3, 5, 10, 25][below(5)]
  const settings = {
    smallBlind: Math.max(1, Math.floor(bigBlind / 2)),
    bigBlind,
    ante: [0, 0, 1, bigBlind][below(4)],
    defaultBuyIn: 1000,
    minBuyIn: 1,
    maxBuyIn: 100000,
    maxSeats: 10,
  }
  let state = createRoomState({ code: 'ABC234', hostId: 'p0', hostName: 'P0', settings })
  const playerCount = 2 + below(9)
  for (let i = 1; i < playerCount; i++) state = addGuest(state, `p${i}`, `P${i}`)
  state.players.forEach((player, seat) => {
    const isShort = random() < 0.35
    player.seat = seat
    player.stack = player.buyIn = 1 + below(bigBlind * (isShort ? 3 : 100))
  })
  state.dealerSeat = below(10)
  return state
}

function randomBet(state: RoomState, actorId: string, random: () => number): GameCommand {
  const legal = legalActions(state, actorId)!
  const roll = random()
  if (roll < 0.15) return { type: 'fold' }
  if (legal.canRaise && roll < 0.3) return { type: 'all-in' }
  if (legal.canRaise && roll < 0.55) return { type: 'raise', to: legal.minimumRaiseTo! }
  return legal.canCheck ? { type: 'check' } : { type: 'call' }
}

/** Splits the chips level by level. Only a player still in the hand starts a new pot. */
function expectedWinnings(state: RoomState, paidIn: Map<string, number>, strength: Map<string, number>) {
  const hand = state.hand!
  const live = hand.participantIds.filter((id) => !hand.foldedPlayerIds.includes(id))
  const winnings = new Map(hand.participantIds.map((id) => [id, 0]))
  const seatsAfterDealer = (id: string) => {
    const seat = state.players.find((player) => player.id === id)!.seat!
    return (seat - state.dealerSeat! + 9) % 10
  }
  const levels = [...new Set(live.map((id) => paidIn.get(id)!))].sort((a, b) => a - b)
  let floor = 0
  for (const level of levels) {
    const ceiling = level === levels.at(-1) ? Infinity : level
    let pot = 0
    for (const paid of paidIn.values()) pot += Math.max(0, Math.min(paid, ceiling) - floor)
    const eligible = live.filter((id) => paidIn.get(id)! >= level)
    const best = Math.max(...eligible.map((id) => strength.get(id)!))
    const winners = eligible
      .filter((id) => strength.get(id) === best)
      .sort((a, b) => seatsAfterDealer(a) - seatsAfterDealer(b))
    winners.forEach((id, index) => {
      const oddChip = index < pot % winners.length ? 1 : 0
      winnings.set(id, winnings.get(id)! + Math.floor(pot / winners.length) + oddChip)
    })
    floor = level
  }
  return winnings
}

function playHand(seed: number) {
  const random = randomFrom(seed)
  let state = dealTable(random)
  const stackBefore = new Map(state.players.map((player) => [player.id, player.stack]))
  // A small range makes ties common.
  const strength = new Map(state.players.map((player) => [player.id, Math.floor(random() * 3)]))
  let expectedStacks: Record<string, number> | null = null

  state = applyCommand(state, 'p0', { type: 'new-hand' })
  while (state.phase !== 'hand-complete') {
    let actorId = 'p0'
    let command: GameCommand
    if (state.phase === 'preparing') command = { type: 'cards-dealt' }
    else if (state.phase.startsWith('await-')) command = { type: 'street-dealt' }
    else if (state.phase === 'runout') command = { type: 'runout-complete' }
    else if (state.phase === 'showdown') {
      const { pots, participantIds } = state.hand!
      const stacks = new Map(state.players.map((player) => [player.id, player.stack]))
      const paidIn = new Map(participantIds.map((id) => [id, stackBefore.get(id)! - stacks.get(id)!]))
      const winnings = expectedWinnings(state, paidIn, strength)
      expectedStacks = Object.fromEntries(
        participantIds.map((id) => [id, stacks.get(id)! + winnings.get(id)!]),
      )

      const eligibleGroups = pots.map((pot) => [...pot.eligiblePlayerIds].sort().join())
      expect(new Set(eligibleGroups).size, `seed ${seed}: two pots for the same players`).toBe(pots.length)

      command = {
        type: 'award-pots',
        awards: pots.map(({ eligiblePlayerIds }, potIndex) => {
          const best = Math.max(...eligiblePlayerIds.map((id) => strength.get(id)!))
          return { potIndex, winnerIds: eligiblePlayerIds.filter((id) => strength.get(id) === best) }
        }),
      }
    } else {
      actorId = state.hand!.actorPlayerId!
      command = randomBet(state, actorId, random)
    }
    state = applyCommand(state, actorId, command)
    expect(roomChipBalance(state).balanced, `seed ${seed}: chips appeared or vanished`).toBe(true)
  }

  if (!expectedStacks) return false
  const stacks = Object.fromEntries(
    state.hand!.participantIds.map((id) => [id, state.players.find((player) => player.id === id)!.stack]),
  )
  expect(stacks, `seed ${seed}: wrong payout`).toEqual(expectedStacks)
  return true
}

it(`pays ${HANDS} random hands exactly as an independent calculation does`, () => {
  let showdowns = 0
  for (let seed = 1; seed <= HANDS; seed++) if (playHand(seed)) showdowns++
  expect(showdowns).toBeGreaterThan(HANDS / 2)
}, 30000)
