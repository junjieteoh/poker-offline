import { formatChips } from '../shared/format'
import type { GameCommand } from '../shared/protocol'
import type { RoomState } from '../shared/types'
import { act } from './hand'
import { applyQueuedChanges } from './seats'
import {
  GameError,
  getPlayer,
  positiveInteger,
  record,
  requireHost,
  requireReason,
  roomChipBalance,
  tableIsBetweenHands,
} from './table'

export function setRoomLock(state: RoomState, actorId: string, locked: boolean) {
  requireHost(state, actorId)
  const next = structuredClone(state)
  next.joinsLocked = locked
  return record(
    next,
    actorId,
    'room-access',
    locked ? 'Joining locked. Existing players can still reconnect.' : 'Joining reopened by the host.',
  )
}

export function pause(state: RoomState, actorId: string) {
  requireHost(state, actorId)
  const next = structuredClone(state)
  next.phaseBeforePause = next.phase
  next.phase = 'paused'
  return record(next, actorId, 'paused', 'The host paused the table.')
}

export function resume(state: RoomState, actorId: string) {
  requireHost(state, actorId)
  if (state.phase !== 'paused' || !state.phaseBeforePause) throw new GameError('The table is not paused.')
  const resumePhase = state.phaseBeforePause
  const next = structuredClone(state)
  next.phase = resumePhase
  next.phaseBeforePause = null
  return record(next, actorId, 'resumed', 'The host resumed the table.')
}

export function transferHost(state: RoomState, actorId: string, playerId: string) {
  requireHost(state, actorId)
  const target = getPlayer(state, playerId)
  if (target.id === actorId || !target.connected || target.seat === null)
    throw new GameError('Choose another connected, seated player.')
  const next = structuredClone(state)
  for (const player of next.players) player.isHost = player.id === playerId
  next.hostPlayerId = playerId
  return record(
    next,
    actorId,
    'host-transferred',
    `${getPlayer(state, actorId).name} made ${target.name} the host.`,
  )
}

export function claimHost(state: RoomState, actorId: string) {
  const host = getPlayer(state, state.hostPlayerId)
  if (host.connected || !host.disconnectedAt || Date.now() - host.disconnectedAt < 60000)
    throw new GameError('Host recovery is available after the host has been disconnected for one minute.')
  const actor = getPlayer(state, actorId)
  if (actor.seat === null || !actor.connected)
    throw new GameError('Only a connected, seated player can recover the table.')
  const next = structuredClone(state)
  for (const player of next.players) player.isHost = player.id === actorId
  next.hostPlayerId = actorId
  return record(next, actorId, 'host-recovered', `${actor.name} became host after ${host.name} disconnected.`)
}

export function hostFold(state: RoomState, actorId: string, playerId: string, reason: string) {
  requireHost(state, actorId)
  requireReason(reason)
  const player = getPlayer(state, playerId)
  if (player.connected || state.hand?.actorPlayerId !== playerId)
    throw new GameError('Only a disconnected player whose turn it is can be folded by the host.')
  const next = act(state, playerId, 'fold')
  next.events.pop()
  next.sequence -= 1
  return record(
    next,
    actorId,
    'host-fold',
    `${getPlayer(state, actorId).name} recorded a fold for ${player.name}: ${reason.trim()}${next.hand?.resultSummary ? ` ${next.hand.resultSummary}` : ''}`,
  )
}

export function correctChips(
  state: RoomState,
  actorId: string,
  command: Extract<GameCommand, { type: 'correct-chips' }>,
) {
  requireHost(state, actorId)
  requireReason(command.reason)
  if (!tableIsBetweenHands(state) && state.phase !== 'reviewing')
    throw new GameError('Chip corrections are available between hands or during final review.')
  positiveInteger(command.amount, 'Correction')
  if (command.fromPlayerId === command.toPlayerId) throw new GameError('Choose two different players.')
  const next = structuredClone(state)
  const from = getPlayer(next, command.fromPlayerId)
  const to = getPlayer(next, command.toPlayerId)
  if (from.seat === null || to.seat === null || from.stack < command.amount)
    throw new GameError('Choose seated players and an amount within the source stack.')
  from.stack -= command.amount
  to.stack += command.amount
  if (next.review) next.review.confirmedPlayerIds = []
  return record(
    next,
    actorId,
    'chips-corrected',
    `Host moved ${formatChips(command.amount)} from ${from.name} to ${to.name}: ${command.reason.trim()}`,
  )
}

export function beginReview(state: RoomState, actorId: string) {
  requireHost(state, actorId)
  if (!tableIsBetweenHands(state)) throw new GameError('Finish the current hand before reviewing results.')
  if (state.players.some((player) => player.pendingRebuy))
    throw new GameError('Approve or decline pending rebuys first.')
  const next = structuredClone(state)
  applyQueuedChanges(next)
  if (!roomChipBalance(next).balanced)
    throw new GameError('Chip totals must balance before ending the session.')
  next.phase = 'reviewing'
  next.review = { confirmedPlayerIds: [], startedAt: Date.now() }
  return record(
    next,
    actorId,
    'review-started',
    'Host opened final results for everyone to review. Play is on hold.',
  )
}

export function confirmResult(state: RoomState, actorId: string) {
  if (state.phase !== 'reviewing' || !state.review) throw new GameError('Results are not being reviewed yet.')
  if (!getPlayer(state, actorId).buyIn) throw new GameError('Only players with a buy-in need to confirm.')
  if (state.review.confirmedPlayerIds.includes(actorId)) return state
  const next = structuredClone(state)
  next.review!.confirmedPlayerIds.push(actorId)
  return record(
    next,
    actorId,
    'result-confirmed',
    `${getPlayer(state, actorId).name} confirmed their final result.`,
  )
}

export function cancelReview(state: RoomState, actorId: string) {
  requireHost(state, actorId)
  if (state.phase !== 'reviewing') throw new GameError('The session is not in review.')
  const next = structuredClone(state)
  next.review = null
  next.phase = next.hand ? 'hand-complete' : 'waiting'
  return record(
    next,
    actorId,
    'review-cancelled',
    'Host resumed play. Previous result confirmations were cleared.',
  )
}

export function endSession(state: RoomState, actorId: string, reason?: string) {
  requireHost(state, actorId)
  if (state.phase !== 'reviewing' || !state.review)
    throw new GameError('Open final review before closing the session.')
  const missing = state.players.filter((p) => p.buyIn > 0 && !state.review!.confirmedPlayerIds.includes(p.id))
  if (missing.length) {
    if (!reason)
      throw new GameError(
        'Wait for everyone to confirm, or explain why you are closing without their confirmation.',
      )
    requireReason(reason)
  }
  if (!roomChipBalance(state).balanced) throw new GameError('Chip totals must balance before closing.')
  const next = structuredClone(state)
  for (const player of next.players) {
    player.cashOut += player.stack
    player.stack = 0
    player.seat = null
    player.pendingRebuy = 0
    player.queuedRebuy = 0
  }
  next.phase = 'closed'
  next.closedAt = Date.now()
  next.undo = null
  next.correction = null
  return record(
    next,
    actorId,
    'session-closed',
    `Session closed. All remaining stacks were recorded as cash-outs.${missing.length ? ` Unconfirmed: ${missing.map((p) => p.name).join(', ')}. Host note: ${reason!.trim()}` : ' Everyone confirmed their result.'}`,
  )
}
