import type { GameCommand, TableSetup } from '../shared/protocol'
import type { RoomSettings, RoomState } from '../shared/types'
import { act, awardPots, cardsDealt, runoutComplete, startNewHand, streetDealt } from './hand'
import {
  approveRebuy,
  cleanName,
  leaveSeat,
  newPlayer,
  rejectRebuy,
  requestRebuy,
  setParticipation,
  takeSeat,
} from './seats'
import {
  beginReview,
  cancelReview,
  claimHost,
  confirmResult,
  correctChips,
  endSession,
  hostFold,
  pause,
  resume,
  setRoomLock,
  transferHost,
} from './session'
import { GameError, positiveInteger } from './table'

/** Undo needs the previous table, so `play` in undo.ts handles it. */
export type TableCommand = Exclude<GameCommand, { type: 'undo-last-action' | 'host-rewind' }>

/** Turns the numbers a host picks into the full rules of a table. */
export function tableSettings({ smallBlind, bigBlind, defaultBuyIn }: TableSetup): RoomSettings {
  if (defaultBuyIn < bigBlind * 10) throw new GameError('Starting stack must be at least 10 big blinds.')
  return {
    smallBlind,
    bigBlind,
    defaultBuyIn,
    minBuyIn: Math.min(defaultBuyIn, bigBlind * 20),
    maxBuyIn: Math.max(defaultBuyIn, bigBlind * 500),
    maxSeats: 10,
  }
}

function validateSettings(settings: RoomSettings) {
  positiveInteger(settings.smallBlind, 'Small blind')
  positiveInteger(settings.bigBlind, 'Big blind')
  positiveInteger(settings.defaultBuyIn, 'Buy-in')
  if (settings.bigBlind < settings.smallBlind)
    throw new GameError('Big blind must be at least the small blind.')
  if (settings.defaultBuyIn < settings.minBuyIn || settings.defaultBuyIn > settings.maxBuyIn) {
    throw new GameError('Default buy-in must be within the table limits.')
  }
  if (settings.maxSeats < 2 || settings.maxSeats > 10)
    throw new GameError('Table size must be between 2 and 10.')
}

export function createRoomState(args: {
  code: string
  hostId: string
  hostName: string
  settings: RoomSettings
}): RoomState {
  validateSettings(args.settings)
  const host = {
    ...newPlayer(args.hostId, cleanName(args.hostName)),
    seat: 0,
    stack: args.settings.defaultBuyIn,
    buyIn: args.settings.defaultBuyIn,
    isHost: true,
  }
  return {
    code: args.code,
    sequence: 0,
    createdAt: Date.now(),
    phase: 'waiting',
    phaseBeforePause: null,
    settings: args.settings,
    hostPlayerId: args.hostId,
    dealerSeat: null,
    players: [host],
    hand: null,
    events: [],
    undo: null,
    correction: null,
    review: null,
    joinsLocked: false,
  }
}

const WHILE_PAUSED = new Set<GameCommand['type']>(['resume', 'transfer-host', 'claim-host'])
const WHILE_REVIEWING = new Set<GameCommand['type']>([
  'confirm-result',
  'cancel-review',
  'end-session',
  'correct-chips',
  'transfer-host',
  'claim-host',
])

/** Returns the table after one command, or throws a GameError that says why the command is not allowed. */
export function applyCommand(state: RoomState, actorId: string, command: TableCommand): RoomState {
  const actor = state.players.find((player) => player.id === actorId)
  if (!actor) throw new GameError('Your player session is no longer in this room.')
  if (state.phase === 'closed') throw new GameError('This session is closed. Its results are read-only.')
  if (command.type === 'set-room-lock') return setRoomLock(state, actorId, command.locked)
  if (state.phase === 'paused' && !WHILE_PAUSED.has(command.type)) throw new GameError('The table is paused.')
  if (state.phase === 'reviewing' && !WHILE_REVIEWING.has(command.type))
    throw new GameError('Review the final results or ask the host to resume play.')

  switch (command.type) {
    case 'take-seat':
      return takeSeat(state, actorId, command.seat)
    case 'sit-out-next':
      return setParticipation(state, actorId, true)
    case 'return-next':
      return setParticipation(state, actorId, false)
    case 'new-hand':
      return startNewHand(state, actorId)
    case 'cards-dealt':
      return cardsDealt(state, actorId)
    case 'fold':
    case 'check':
    case 'call':
    case 'all-in':
      return act(state, actorId, command.type)
    case 'raise':
      return act(state, actorId, 'raise', command.to)
    case 'street-dealt':
      return streetDealt(state, actorId)
    case 'runout-complete':
      return runoutComplete(state, actorId)
    case 'award-pots':
      return awardPots(state, actorId, command.awards)
    case 'request-rebuy':
      return requestRebuy(state, actorId, command.amount)
    case 'approve-rebuy':
      return approveRebuy(state, actorId, command.playerId)
    case 'leave-seat':
      return leaveSeat(state, actorId)
    case 'pause':
      return pause(state, actorId)
    case 'resume':
      return resume(state, actorId)
    case 'transfer-host':
      return transferHost(state, actorId, command.playerId)
    case 'claim-host':
      return claimHost(state, actorId)
    case 'host-fold':
      return hostFold(state, actorId, command.playerId, command.reason)
    case 'correct-chips':
      return correctChips(state, actorId, command)
    case 'reject-rebuy':
      return rejectRebuy(state, actorId, command.playerId)
    case 'begin-review':
      return beginReview(state, actorId)
    case 'confirm-result':
      return confirmResult(state, actorId)
    case 'cancel-review':
      return cancelReview(state, actorId)
    case 'end-session':
      return endSession(state, actorId, command.reason)
  }
}
