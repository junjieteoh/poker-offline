import type { GameCommand } from '../shared/protocol'
import type { Player, RoomPhase, RoomState } from '../shared/types'

export class GameError extends Error {}

/** Undo needs the previous table, so `play` in undo.ts handles it. */
export type TableCommand = Exclude<GameCommand, { type: 'undo-last-action' | 'host-rewind' }>
export type CommandOf<T extends TableCommand['type']> = Extract<TableCommand, { type: T }>

/** Who may give a command, when, and what it does. `run` changes the table and says what happened. */
export interface Rule<C> {
  by?: 'host' | 'dealer'
  during: readonly RoomPhase[]
  otherwise?: string
  run: (state: RoomState, actor: Player, command: C) => string
}
export type Rules = { [T in TableCommand['type']]: Rule<CommandOf<T>> }

export function getPlayer(state: RoomState, playerId: string) {
  const player = state.players.find(({ id }) => id === playerId)
  if (!player) throw new GameError('Player was not found.')
  return player
}

export function handOf({ hand }: RoomState) {
  if (!hand) throw new GameError('No hand is being played.')
  return hand
}

export const isHostOrDealer = ({ hostPlayerId, hand }: RoomState, playerId: string) =>
  playerId === hostPlayerId || playerId === hand?.dealerPlayerId

export function requireHost(state: RoomState, actorId: string) {
  if (state.hostPlayerId !== actorId) throw new GameError('Only the host can do that.')
}

export function requireReason(reason: string) {
  if (reason.trim().length < 8) throw new GameError('Explain the correction in 8–200 characters.')
}

export const BETWEEN_HANDS: readonly RoomPhase[] = ['waiting', 'hand-complete']
export const tableIsBetweenHands = ({ phase }: RoomState) => BETWEEN_HANDS.includes(phase)

export function record(state: RoomState, actorId: string, type: string, message: string): RoomState {
  const sequence = state.sequence + 1
  const event = { id: crypto.randomUUID(), sequence, type, actorId, message, at: Date.now() }
  return { ...state, sequence, events: [...state.events.slice(-99), event] }
}

const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0)

export function roomChipBalance({ players, hand }: RoomState) {
  const totalIn = sum(players.map((player) => player.buyIn))
  const held = sum(players.map((player) => player.stack + player.cashOut))
  const livePot = hand?.resultSummary === null ? sum(Object.values(hand.totalContributions)) : 0
  return { totalIn, livePot, balanced: totalIn === held + livePot }
}

export function requireChipsAddUp(state: RoomState) {
  const amounts = state.players.flatMap((p) => [p.stack, p.buyIn, p.cashOut, p.pendingRebuy, p.queuedRebuy])
  if (roomChipBalance(state).balanced && amounts.every((n) => Number.isSafeInteger(n) && n >= 0)) return
  throw new GameError(
    'That action failed the chip safety check. Nothing was changed; ask the host to review the ledger.',
  )
}

export const netChips = ({ cashOut, stack, buyIn }: Player) => cashOut + stack - buyIn
