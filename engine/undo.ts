import type { GameCommand } from '../shared/protocol'
import type { RoomState } from '../shared/types'
import { applyCommand } from './game'
import { GameError, getPlayer, record, requireChipsAddUp, requireHost, requireReason } from './table'

const UNDO_WINDOW_MS = 5000
const BETS = new Set<GameCommand['type']>(['fold', 'check', 'call', 'raise', 'all-in'])
const HOST_CAN_REVERSE = new Set<GameCommand['type']>([...BETS, 'award-pots', 'host-fold'])

/** The table, and the one to go back to if its last action was a mistake. */
export interface Table {
  state: RoomState
  undoSnapshot?: { state: RoomState; afterSequence: number }
}

/** Applies any command, including undo, and checks that no chips appeared or vanished. */
export function play(table: Table, actorId: string, command: GameCommand): Table {
  const next = change(table, actorId, command)
  requireChipsAddUp(next.state)
  return next
}

function change(table: Table, actorId: string, command: GameCommand): Table {
  if (command.type === 'undo-last-action') return undoOwnBet(table, actorId)
  if (command.type === 'host-rewind') return reverseForTable(table, actorId, command.reason)

  const state = applyCommand(table.state, actorId, command)
  if (!HOST_CAN_REVERSE.has(command.type))
    return { state: { ...state, undo: null, correction: null }, undoSnapshot: undefined }
  return {
    state: {
      ...state,
      undo: BETS.has(command.type) ? { playerId: actorId, expiresAt: Date.now() + UNDO_WINDOW_MS } : null,
      correction: { label: state.events.at(-1)!.message, afterSequence: state.sequence },
    },
    undoSnapshot: { state: table.state, afterSequence: state.sequence },
  }
}

function undoOwnBet(table: Table, actorId: string) {
  const { undo } = table.state
  if (undo?.playerId !== actorId || Date.now() > undo.expiresAt) throw tooLate()
  const { name } = getPlayer(table.state, actorId)
  return goBack(table, actorId, 'action-undone', `${name} undid their last action.`)
}

function reverseForTable(table: Table, actorId: string, reason: string) {
  requireHost(table.state, actorId)
  requireReason(reason)
  return goBack(table, actorId, 'host-correction', `Host reversed the last action: ${reason.trim()}`)
}

/** Restores the chips and the betting. The history and who is connected stay as they are now. */
function goBack({ state, undoSnapshot }: Table, actorId: string, type: string, message: string): Table {
  if (undoSnapshot?.afterSequence !== state.sequence) throw tooLate()
  const restored = structuredClone(undoSnapshot.state)
  restored.sequence = state.sequence
  restored.events = state.events
  restored.undo = null
  restored.correction = null
  for (const player of restored.players) {
    const { connected, disconnectedAt } = getPlayer(state, player.id)
    Object.assign(player, { connected, disconnectedAt })
  }
  return { state: record(restored, actorId, type, message), undoSnapshot: undefined }
}

const tooLate = () => new GameError('That action can no longer be undone.')
