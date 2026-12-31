import { formatChips } from '../shared/format'
import type { Player, RoomPhase, RoomState } from '../shared/types'
import {
  BETWEEN_HANDS,
  GameError,
  getPlayer,
  isHostOrDealer,
  record,
  tableIsBetweenHands,
  type Rule,
  type Rules,
} from './table'

type Seated = Player & { seat: number }

export const seated = ({ players }: RoomState) =>
  players.filter((player): player is Seated => player.seat !== null)

/** Everyone in the order they act: from the seat after this one, round to this one. */
export function clockwise<P extends Seated>(players: P[], from: number | null) {
  const isAfter = ({ seat }: P) => seat > (from ?? -1)
  const bySeat = players.toSorted((a, b) => a.seat - b.seat)
  return [...bySeat.filter(isAfter), ...bySeat.filter((player) => !isAfter(player))]
}

export function newPlayer(id: string, name: string): Player {
  return {
    id,
    name: name.trim().replace(/\s+/g, ' '),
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

export function addGuest(state: RoomState, playerId: string, nickname: string): RoomState {
  if (state.phase === 'closed' || state.phase === 'reviewing')
    throw new GameError('This session is ending. Ask the host to start a new table.')
  if (state.joinsLocked)
    throw new GameError('This table is locked. Ask the host to reopen joining in Table menu.')
  if (state.players.length >= 30) throw new GameError('This room has reached its player limit.')
  const guest = newPlayer(playerId, nickname)
  const { name } = guest
  if (state.players.some((player) => player.name.toLocaleLowerCase() === name.toLocaleLowerCase()))
    throw new GameError('That nickname is already being used in this room.')
  // Undo would put back a table that the new player was not at.
  const next = { ...state, players: [...state.players, guest], undo: null, correction: null }
  return record(next, playerId, 'join', `${name} joined the room.`)
}

export function applyQueuedChanges(state: RoomState) {
  for (const player of state.players) {
    player.sittingOut = willSitOut(player)
    player.sitOutNext = false
    player.returnNext = false
  }
  addQueuedRebuys(state)
}

export function addQueuedRebuys(state: RoomState) {
  for (const player of state.players) {
    player.stack += player.queuedRebuy
    player.buyIn += player.queuedRebuy
    player.queuedRebuy = 0
  }
}

const willSitOut = (player: Player) => !player.returnNext && (player.sitOutNext || player.sittingOut)
const hasChips = (player: Player) => player.stack + player.queuedRebuy > 0
export const eligibleForNextHand = (player: Player) =>
  player.seat !== null && hasChips(player) && !willSitOut(player)

export function nextHandStatus(state: RoomState, playerId: string) {
  const player = getPlayer(state, playerId)
  const isSeated = player.seat !== null
  const ready = state.players.filter(eligibleForNextHand)
  const mayDeal = isHostOrDealer(state, playerId)
  const enough = ready.length >= 2
  const canReturn = isSeated && willSitOut(player)
  const needsChips = isSeated && !hasChips(player)
  const reason = () => {
    if (canReturn) return 'You’re sitting out of the next hand.'
    if (needsChips) return 'Add chips to play the next hand.'
    if (!enough) {
      const others = seated(state).filter((other) => !ready.includes(other))
      const waitingFor = others.map((p) => `${p.name} ${willSitOut(p) ? 'is sitting out' : 'needs chips'}`)
      return waitingFor.join(' · ') || 'Waiting for another player to take a seat.'
    }
    if (!mayDeal) return 'Waiting for the host or dealer to start.'
    return isSeated ? 'Ready for the next hand.' : 'Take a seat to start the next hand.'
  }
  const isReady = playerId === state.hostPlayerId || ready.includes(player)
  return {
    canStart: tableIsBetweenHands(state) && mayDeal && isReady && enough,
    canReturn,
    needsChips,
    reason: reason(),
  }
}

/** Every phase except the ones that stop play. */
export const PLAYING: readonly RoomPhase[] = [
  ...BETWEEN_HANDS,
  'preparing',
  'preflop',
  'await-flop',
  'flop',
  'await-turn',
  'turn',
  'await-river',
  'river',
  'runout',
  'showdown',
]

const sitOut = (isOut: boolean): Rule<unknown> => ({
  during: PLAYING,
  run(state, player) {
    if (player.seat === null) throw new GameError('Take a seat first.')
    const isNow = tableIsBetweenHands(state)
    if (isNow) player.sittingOut = isOut
    player.sitOutNext = !isNow && isOut
    player.returnNext = !isNow && !isOut
    return `${player.name} will ${isOut ? 'sit out' : 'return'} next hand.`
  },
})

export const seatRules = {
  'sit-out-next': sitOut(true),
  'return-next': sitOut(false),
  'take-seat': {
    during: BETWEEN_HANDS,
    otherwise: 'Seat changes are available between hands.',
    run(state, player, { seat }) {
      if (state.players.some((other) => other.seat === seat && other !== player))
        throw new GameError('That seat was just taken.')
      Object.assign(player, { seat, sittingOut: false, sitOutNext: false } satisfies Partial<Player>)
      if (player.stack === 0 && player.buyIn === player.cashOut) {
        player.stack = state.settings.defaultBuyIn
        player.buyIn += state.settings.defaultBuyIn
      }
      return `${player.name} took seat ${seat + 1} with ${formatChips(player.stack)}.`
    },
  },
  'leave-seat': {
    during: BETWEEN_HANDS,
    otherwise: 'Cash out after the current hand.',
    run(_, player) {
      if (player.pendingRebuy || player.queuedRebuy)
        throw new GameError('Resolve the pending rebuy before cashing out.')
      const amount = player.stack
      player.cashOut += amount
      Object.assign(player, { seat: null, stack: 0, sittingOut: false } satisfies Partial<Player>)
      return `${player.name} left the seat with ${formatChips(amount)}.`
    },
  },
  'request-rebuy': {
    during: PLAYING,
    run({ settings }, player, { amount }) {
      if (player.seat === null) throw new GameError('Take a seat before requesting more chips.')
      if (player.pendingRebuy || player.queuedRebuy)
        throw new GameError('Your rebuy is already waiting to be added.')
      if (amount < settings.minBuyIn || amount > settings.maxBuyIn)
        throw new GameError('Rebuy is outside the table limits.')
      player.pendingRebuy = amount
      return `${player.name} requested ${formatChips(amount)} more chips.`
    },
  },
  'approve-rebuy': {
    by: 'host',
    during: PLAYING,
    run(state, _, { playerId }) {
      const player = getPlayer(state, playerId)
      const amount = player.pendingRebuy
      if (!amount) throw new GameError('That player has no pending rebuy.')
      player.pendingRebuy = 0
      player.queuedRebuy = amount
      const isNow = tableIsBetweenHands(state)
      if (isNow) addQueuedRebuys(state)
      return `${player.name} received ${formatChips(amount)} more chips${isNow ? '' : ' after the current hand'}.`
    },
  },
  'reject-rebuy': {
    by: 'host',
    during: PLAYING,
    run(state, _, { playerId }) {
      const player = getPlayer(state, playerId)
      if (!player.pendingRebuy) throw new GameError('No pending request to decline.')
      player.pendingRebuy = 0
      return `Host declined ${player.name}’s rebuy request.`
    },
  },
} satisfies Partial<Rules>
