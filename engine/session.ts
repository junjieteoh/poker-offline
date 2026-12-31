import { formatChips } from '../shared/format'
import { STREETS, type Player, type RoomPhase, type RoomState } from '../shared/types'
import { act } from './hand'
import { applyQueuedChanges, PLAYING } from './seats'
import {
  BETWEEN_HANDS,
  GameError,
  getPlayer,
  requireReason,
  roomChipBalance,
  type CommandOf,
  type Rules,
} from './table'

const UNTIL_CLOSED: readonly RoomPhase[] = [...PLAYING, 'paused', 'reviewing']

function setHost(state: RoomState, host: Player) {
  state.hostPlayerId = host.id
  for (const player of state.players) player.isHost = player === host
}

function correctChips(state: RoomState, _: Player, command: CommandOf<'correct-chips'>) {
  const { fromPlayerId, toPlayerId, amount, reason } = command
  requireReason(reason)
  if (fromPlayerId === toPlayerId) throw new GameError('Choose two different players.')
  const from = getPlayer(state, fromPlayerId)
  const to = getPlayer(state, toPlayerId)
  if (from.seat === null || to.seat === null || from.stack < amount)
    throw new GameError('Choose seated players and an amount within the source stack.')
  from.stack -= amount
  to.stack += amount
  if (state.review) state.review.confirmedPlayerIds = []
  return `Host moved ${formatChips(amount)} from ${from.name} to ${to.name}: ${reason.trim()}`
}

function endSession(state: RoomState, _: Player, { reason = '' }: CommandOf<'end-session'>) {
  const missing = state.players.filter(
    ({ id, buyIn }) => buyIn > 0 && !state.review?.confirmedPlayerIds.includes(id),
  )
  if (missing.length && !reason)
    throw new GameError(
      'Wait for everyone to confirm, or explain why you are closing without their confirmation.',
    )
  if (missing.length) requireReason(reason)
  for (const player of state.players) {
    player.cashOut += player.stack
    Object.assign(player, { seat: null, stack: 0 } satisfies Partial<Player>)
  }
  state.phase = 'closed'
  const note = missing.length
    ? `Unconfirmed: ${missing.map(({ name }) => name).join(', ')}. Host note: ${reason.trim()}`
    : 'Everyone confirmed their result.'
  return `Session closed. All remaining stacks were recorded as cash-outs. ${note}`
}

export const sessionRules = {
  'set-room-lock': {
    by: 'host',
    during: UNTIL_CLOSED,
    run(state, _, { locked }) {
      state.joinsLocked = locked
      return locked
        ? 'Joining locked. Existing players can still reconnect.'
        : 'Joining reopened by the host.'
    },
  },
  pause: {
    by: 'host',
    during: PLAYING,
    run(state) {
      Object.assign(state, { phase: 'paused', phaseBeforePause: state.phase })
      return 'The host paused the table.'
    },
  },
  resume: {
    by: 'host',
    during: ['paused'],
    otherwise: 'The table is not paused.',
    run(state) {
      Object.assign(state, { phase: state.phaseBeforePause, phaseBeforePause: null })
      return 'The host resumed the table.'
    },
  },
  'transfer-host': {
    by: 'host',
    during: UNTIL_CLOSED,
    run(state, actor, { playerId }) {
      const target = getPlayer(state, playerId)
      if (target === actor || !target.connected || target.seat === null)
        throw new GameError('Choose another connected, seated player.')
      setHost(state, target)
      return `${actor.name} made ${target.name} the host.`
    },
  },
  'claim-host': {
    during: UNTIL_CLOSED,
    run(state, actor) {
      const host = getPlayer(state, state.hostPlayerId)
      if (host.connected || !host.disconnectedAt || Date.now() - host.disconnectedAt < 60_000)
        throw new GameError('Host recovery is available after the host has been disconnected for one minute.')
      if (actor.seat === null || !actor.connected)
        throw new GameError('Only a connected, seated player can recover the table.')
      setHost(state, actor)
      return `${actor.name} became host after ${host.name} disconnected.`
    },
  },
  'host-fold': {
    by: 'host',
    during: STREETS,
    otherwise: 'Only a disconnected player whose turn it is can be folded by the host.',
    run(state, actor, { playerId, reason }) {
      requireReason(reason)
      const player = getPlayer(state, playerId)
      if (player.connected || state.hand?.actorPlayerId !== playerId)
        throw new GameError('Only a disconnected player whose turn it is can be folded by the host.')
      act(state, player, { type: 'fold' })
      const result = state.hand.resultSummary ? ` ${state.hand.resultSummary}` : ''
      return `${actor.name} recorded a fold for ${player.name}: ${reason.trim()}${result}`
    },
  },
  'correct-chips': {
    by: 'host',
    during: [...BETWEEN_HANDS, 'reviewing'],
    otherwise: 'Chip corrections are available between hands or during final review.',
    run: correctChips,
  },
  'begin-review': {
    by: 'host',
    during: BETWEEN_HANDS,
    otherwise: 'Finish the current hand before reviewing results.',
    run(state) {
      if (state.players.some(({ pendingRebuy }) => pendingRebuy))
        throw new GameError('Approve or decline pending rebuys first.')
      applyQueuedChanges(state)
      if (!roomChipBalance(state).balanced)
        throw new GameError('Chip totals must balance before ending the session.')
      const review = { confirmedPlayerIds: [] }
      Object.assign(state, { phase: 'reviewing', review } satisfies Partial<RoomState>)
      return 'Host opened final results for everyone to review. Play is on hold.'
    },
  },
  'confirm-result': {
    during: ['reviewing'],
    otherwise: 'Results are not being reviewed yet.',
    run(state, player) {
      if (!player.buyIn) throw new GameError('Only players with a buy-in need to confirm.')
      state.review?.confirmedPlayerIds.push(player.id)
      return `${player.name} confirmed their final result.`
    },
  },
  'cancel-review': {
    by: 'host',
    during: ['reviewing'],
    otherwise: 'The session is not in review.',
    run(state) {
      const phase = state.hand ? 'hand-complete' : 'waiting'
      Object.assign(state, { phase, review: null } satisfies Partial<RoomState>)
      return 'Host resumed play. Previous result confirmations were cleared.'
    },
  },
  'end-session': {
    by: 'host',
    during: ['reviewing'],
    otherwise: 'Open final review before closing the session.',
    run: endSession,
  },
} satisfies Partial<Rules>
