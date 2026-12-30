import type { Player, RoomEvent, RoomState } from '../shared/types'

export class GameError extends Error {}

export const positiveInteger = (value: number, label: string) => {
  if (!Number.isSafeInteger(value) || value <= 0)
    throw new GameError(`${label} must be a positive whole number.`)
}

export function getPlayer(state: RoomState, playerId: string) {
  const player = state.players.find((candidate) => candidate.id === playerId)
  if (!player) throw new GameError('Player was not found.')
  return player
}

export function requireHost(state: RoomState, actorId: string) {
  if (state.hostPlayerId !== actorId) throw new GameError('Only the host can do that.')
}

export function isHostOrDealer(state: RoomState, actorId: string) {
  return actorId === state.hostPlayerId || actorId === state.hand?.dealerPlayerId
}

export function requireHostOrDealer(state: RoomState, actorId: string) {
  if (!isHostOrDealer(state, actorId)) throw new GameError('Only the dealer or host can do that.')
}

export function requireReason(reason: string) {
  if (reason.trim().length < 8 || reason.length > 200)
    throw new GameError('Explain the correction in 8–200 characters.')
}

export function tableIsBetweenHands(state: RoomState) {
  return state.phase === 'waiting' || state.phase === 'hand-complete'
}

export function record(state: RoomState, actorId: string | null, type: string, message: string): RoomState {
  state.sequence += 1
  const event: RoomEvent = {
    id: crypto.randomUUID(),
    sequence: state.sequence,
    type,
    actorId,
    message,
    at: Date.now(),
    handNumber: state.hand?.number ?? null,
  }
  state.events = [...state.events.slice(-99), event]
  return state
}

export function roomChipBalance(state: RoomState) {
  const totalIn = state.players.reduce((sum, player) => sum + player.buyIn, 0)
  const stacks = state.players.reduce((sum, player) => sum + player.stack, 0)
  const cashOuts = state.players.reduce((sum, player) => sum + player.cashOut, 0)
  const effectivePhase = state.phase === 'paused' ? state.phaseBeforePause : state.phase
  const livePot =
    ['hand-complete', 'reviewing', 'closed'].includes(effectivePhase ?? '') || !state.hand
      ? 0
      : Object.values(state.hand.totalContributions).reduce((a, b) => a + b, 0)
  return { totalIn, stacks, cashOuts, livePot, balanced: totalIn === stacks + cashOuts + livePot }
}

export function requireChipsAddUp(state: RoomState) {
  const amounts = state.players.flatMap((p) => [p.stack, p.buyIn, p.cashOut, p.pendingRebuy, p.queuedRebuy])
  if (roomChipBalance(state).balanced && amounts.every((n) => Number.isSafeInteger(n) && n >= 0)) return
  throw new GameError(
    'That action failed the chip safety check. Nothing was changed; ask the host to review the ledger.',
  )
}

export const netChips = ({ cashOut, stack, buyIn }: Player) => cashOut + stack - buyIn
