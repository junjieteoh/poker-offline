import { formatChips } from '../shared/format'
import type { Player, RoomState } from '../shared/types'
import { GameError, getPlayer, isHostOrDealer, record, requireHost, tableIsBetweenHands } from './table'

export function cleanName(input: string) {
  const name = input.trim().replace(/\s+/g, ' ').slice(0, 20)
  if (name.length < 1) throw new GameError('Enter a nickname.')
  return name
}

export function newPlayer(id: string, name: string): Player {
  return {
    id,
    name,
    seat: null,
    stack: 0,
    buyIn: 0,
    cashOut: 0,
    isHost: false,
    connected: false,
    sittingOut: false,
    sitOutNext: false,
    returnNext: false,
    pendingRebuy: 0,
    queuedRebuy: 0,
  }
}

export function addGuest(state: RoomState, playerId: string, nameInput: string): RoomState {
  if (state.phase === 'closed' || state.phase === 'reviewing')
    throw new GameError('This session is ending. Ask the host to start a new table.')
  if (state.joinsLocked)
    throw new GameError('This table is locked. Ask the host to reopen joining in Table menu.')
  if (state.players.length >= 30) throw new GameError('This room has reached its player limit.')
  const name = cleanName(nameInput)
  if (state.players.some((player) => player.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    throw new GameError('That nickname is already being used in this room.')
  }
  const next = structuredClone(state)
  next.players.push(newPlayer(playerId, name))
  // Undo would put back a table that the new player was not at.
  next.undo = null
  next.correction = null
  return record(next, playerId, 'player-joined', `${name} joined the room.`)
}

export function takeSeat(state: RoomState, actorId: string, seat: number) {
  if (!tableIsBetweenHands(state)) throw new GameError('Seat changes are available between hands.')
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.settings.maxSeats)
    throw new GameError('Choose an available seat.')
  if (state.players.some((player) => player.seat === seat && player.id !== actorId))
    throw new GameError('That seat was just taken.')
  const next = structuredClone(state)
  const player = getPlayer(next, actorId)
  player.seat = seat
  player.sittingOut = false
  player.sitOutNext = false
  if (player.stack === 0 && player.buyIn === player.cashOut) {
    player.stack = next.settings.defaultBuyIn
    player.buyIn += next.settings.defaultBuyIn
  }
  return record(
    next,
    actorId,
    'seat-taken',
    `${player.name} took seat ${seat + 1} with ${formatChips(player.stack)}.`,
  )
}

export function leaveSeat(state: RoomState, actorId: string) {
  if (!tableIsBetweenHands(state)) throw new GameError('Cash out after the current hand.')
  const next = structuredClone(state)
  const player = getPlayer(next, actorId)
  if (player.pendingRebuy || player.queuedRebuy)
    throw new GameError('Resolve the pending rebuy before cashing out.')
  const amount = player.stack
  player.cashOut += amount
  player.stack = 0
  player.seat = null
  player.sittingOut = false
  return record(next, actorId, 'cash-out', `${player.name} left the seat with ${formatChips(amount)}.`)
}

export function setParticipation(state: RoomState, actorId: string, sittingOut: boolean) {
  const next = structuredClone(state)
  const player = getPlayer(next, actorId)
  if (player.seat === null) throw new GameError('Take a seat first.')
  if (tableIsBetweenHands(next)) {
    player.sittingOut = sittingOut
    player.sitOutNext = false
    player.returnNext = false
  } else if (sittingOut) {
    player.sitOutNext = true
    player.returnNext = false
  } else {
    player.returnNext = true
    player.sitOutNext = false
  }
  return record(
    next,
    actorId,
    sittingOut ? 'sit-out' : 'return',
    `${player.name} will ${sittingOut ? 'sit out' : 'return'} next hand.`,
  )
}

export function applyQueuedChanges(state: RoomState) {
  for (const player of state.players) {
    if (player.sitOutNext) player.sittingOut = true
    if (player.returnNext) player.sittingOut = false
    player.sitOutNext = false
    player.returnNext = false
  }
  addQueuedRebuys(state)
}

export function eligibleForNextHand(player: Player) {
  const sittingOut = player.returnNext ? false : player.sitOutNext || player.sittingOut
  return player.seat !== null && player.stack + player.queuedRebuy > 0 && !sittingOut
}

export function nextHandStatus(state: RoomState, playerId: string) {
  const player = getPlayer(state, playerId)
  const ready = state.players.filter(eligibleForNextHand)
  const between = tableIsBetweenHands(state)
  const returning = player.returnNext || (!player.sittingOut && !player.sitOutNext)
  const canReturn = player.seat !== null && !returning
  const needsChips = player.seat !== null && player.stack + player.queuedRebuy === 0
  const waitingFor = state.players
    .filter((p) => p.seat !== null && !eligibleForNextHand(p))
    .map(
      (p) =>
        `${p.name} ${p.returnNext || (!p.sittingOut && !p.sitOutNext) ? 'needs chips' : 'is sitting out'}`,
    )
  const reason = canReturn
    ? 'You’re sitting out of the next hand.'
    : needsChips
      ? 'Add chips to play the next hand.'
      : ready.length < 2
        ? waitingFor.length
          ? waitingFor.join(' · ')
          : 'Waiting for another player to take a seat.'
        : !isHostOrDealer(state, playerId)
          ? 'Waiting for the host or dealer to start.'
          : player.seat === null
            ? 'Take a seat to start the next hand.'
            : 'Ready for the next hand.'
  return {
    canStart:
      between &&
      isHostOrDealer(state, playerId) &&
      (playerId === state.hostPlayerId || eligibleForNextHand(player)) &&
      ready.length >= 2,
    canReturn,
    needsChips,
    reason,
  }
}

export function requestRebuy(state: RoomState, actorId: string, amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new GameError('Enter a valid rebuy amount.')
  const next = structuredClone(state)
  const player = getPlayer(next, actorId)
  if (player.seat === null) throw new GameError('Take a seat before requesting more chips.')
  if (player.pendingRebuy > 0 || player.queuedRebuy > 0)
    throw new GameError('Your rebuy is already waiting to be added.')
  if (amount < next.settings.minBuyIn || amount > next.settings.maxBuyIn)
    throw new GameError('Rebuy is outside the table limits.')
  player.pendingRebuy = amount
  return record(
    next,
    actorId,
    'rebuy-requested',
    `${player.name} requested ${formatChips(amount)} more chips.`,
  )
}

export function approveRebuy(state: RoomState, actorId: string, playerId: string) {
  requireHost(state, actorId)
  const next = structuredClone(state)
  const player = getPlayer(next, playerId)
  if (player.pendingRebuy <= 0) throw new GameError('That player has no pending rebuy.')
  const amount = player.pendingRebuy
  player.pendingRebuy = 0
  if (tableIsBetweenHands(next)) {
    player.stack += amount
    player.buyIn += amount
  } else {
    player.queuedRebuy += amount
  }
  return record(
    next,
    actorId,
    'rebuy-approved',
    `${player.name} received ${formatChips(amount)} more chips${tableIsBetweenHands(next) ? '.' : ' after the current hand.'}`,
  )
}

export function rejectRebuy(state: RoomState, actorId: string, playerId: string) {
  requireHost(state, actorId)
  const next = structuredClone(state)
  const player = getPlayer(next, playerId)
  if (!player.pendingRebuy) throw new GameError('No pending request to decline.')
  player.pendingRebuy = 0
  return record(next, actorId, 'rebuy-declined', `Host declined ${player.name}’s rebuy request.`)
}

export function addQueuedRebuys(state: RoomState) {
  for (const player of state.players) {
    player.stack += player.queuedRebuy
    player.buyIn += player.queuedRebuy
    player.queuedRebuy = 0
  }
}
