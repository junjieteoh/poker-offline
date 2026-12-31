export const STREETS = ['preflop', 'flop', 'turn', 'river'] as const
export type Street = (typeof STREETS)[number]

/** The phases that always have a hand. */
export type HandPhase =
  'preparing' | Street | 'await-flop' | 'await-turn' | 'await-river' | 'runout' | 'showdown' | 'hand-complete'

/** Each phase carries exactly what it needs, so checking the phase is enough to use its data. */
type Stage =
  | { phase: 'waiting'; hand: null; phaseBeforePause: null; review: null }
  | { phase: HandPhase; hand: HandState; phaseBeforePause: null; review: null }
  | { phase: 'paused'; hand: HandState | null; phaseBeforePause: 'waiting' | HandPhase; review: null }
  | { phase: 'reviewing' | 'closed'; hand: HandState | null; phaseBeforePause: null; review: Review }

export type RoomPhase = Stage['phase']

interface Review {
  confirmedPlayerIds: string[]
}

export interface RoomSettings {
  smallBlind: number
  bigBlind: number
  defaultBuyIn: number
  minBuyIn: number
  maxBuyIn: number
  maxSeats: number
}

export interface Player {
  id: string
  name: string
  seat: number | null
  stack: number
  buyIn: number
  cashOut: number
  isHost: boolean
  connected: boolean
  disconnectedAt?: number
  sittingOut: boolean
  sitOutNext: boolean
  returnNext: boolean
  pendingRebuy: number
  queuedRebuy: number
}

export interface Pot {
  amount: number
  eligiblePlayerIds: string[]
}

export interface HandAction {
  id: string
  playerId: string
  type: 'small-blind' | 'big-blind' | 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'all-in' | 'refund'
  amount: number
  street: Street
}

export interface HandState {
  id: string
  number: number
  street: Street
  participantIds: string[]
  dealerPlayerId: string
  smallBlindPlayerId: string
  bigBlindPlayerId: string
  actorPlayerId: string | null
  currentBet: number
  minimumRaise: number
  totalContributions: Record<string, number>
  streetContributions: Record<string, number>
  actedThisStreet: Record<string, boolean>
  actedAtBet: Record<string, number>
  foldedPlayerIds: string[]
  allInPlayerIds: string[]
  actions: HandAction[]
  pots: Pot[]
  resultSummary: string | null
}

export interface RoomEvent {
  id: string
  sequence: number
  type: string
  actorId: string | null
  message: string
  at: number
}

export type RoomState = Stage & {
  code: string
  sequence: number
  settings: RoomSettings
  hostPlayerId: string
  dealerSeat: number | null
  players: Player[]
  events: RoomEvent[]
  undo: { playerId: string; expiresAt: number } | null
  correction: { label: string } | null
  joinsLocked: boolean
  expiresAt?: number
}

export type ServerMessage =
  | { type: 'pong' }
  | { type: 'snapshot'; state: RoomState; ackCommandId?: string }
  | { type: 'error'; message: string; commandId?: string; state?: RoomState }

export interface RoomSession {
  roomCode: string
  playerId: string
  token: string
}

export interface SessionResponse extends RoomSession {
  state: RoomState
}
