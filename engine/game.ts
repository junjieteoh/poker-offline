import type { TableSetup } from '../shared/protocol'
import type { RoomPhase, RoomSettings, RoomState } from '../shared/types'
import { handRules } from './hand'
import { newPlayer, seatRules } from './seats'
import { sessionRules } from './session'
import { GameError, isHostOrDealer, record, requireHost, type Rules, type TableCommand } from './table'

export type { TableCommand } from './table'

const RULES: Rules = { ...handRules, ...seatRules, ...sessionRules }

const STOPPED: Partial<Record<RoomPhase, string>> = {
  closed: 'This session is closed. Its results are read-only.',
  paused: 'The table is paused.',
  reviewing: 'Review the final results or ask the host to resume play.',
}

/** Turns the numbers a host picks into the full rules of a table. */
export function tableSettings({ smallBlind, bigBlind, defaultBuyIn }: TableSetup): RoomSettings {
  if (defaultBuyIn < bigBlind * 10) throw new GameError('Starting stack must be at least 10 big blinds.')
  if (bigBlind < smallBlind) throw new GameError('Big blind must be at least the small blind.')
  return {
    smallBlind,
    bigBlind,
    defaultBuyIn,
    minBuyIn: Math.min(defaultBuyIn, bigBlind * 20),
    maxBuyIn: Math.max(defaultBuyIn, bigBlind * 500),
    maxSeats: 10,
  }
}

export function createRoomState(args: {
  code: string
  hostId: string
  hostName: string
  settings: RoomSettings
}): RoomState {
  const { code, hostId, hostName, settings } = args
  const { defaultBuyIn } = settings
  const host = { ...newPlayer(hostId, hostName), seat: 0, stack: defaultBuyIn, buyIn: defaultBuyIn }
  return {
    code,
    sequence: 0,
    phase: 'waiting',
    phaseBeforePause: null,
    settings,
    hostPlayerId: hostId,
    dealerSeat: null,
    players: [{ ...host, isHost: true }],
    hand: null,
    events: [],
    undo: null,
    correction: null,
    review: null,
    joinsLocked: false,
  }
}

/** Returns the table after one command, or throws a GameError that says why the command is not allowed. */
export function applyCommand<T extends TableCommand['type']>(
  state: RoomState,
  actorId: string,
  command: Extract<TableCommand, { type: T }>,
): RoomState {
  const next = structuredClone(state)
  const actor = next.players.find(({ id }) => id === actorId)
  if (!actor) throw new GameError('Your player session is no longer in this room.')
  const { by, during, otherwise, run } = RULES[command.type]
  if (!during.includes(state.phase)) throw new GameError(STOPPED[state.phase] ?? otherwise)
  if (by === 'host') requireHost(state, actorId)
  if (by === 'dealer' && !isHostOrDealer(state, actorId))
    throw new GameError('Only the dealer or host can do that.')
  return record(next, actorId, command.type, run(next, actor, command))
}
