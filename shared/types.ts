export type Street = 'preflop' | 'flop' | 'turn' | 'river'

export type RoomPhase =
  | 'waiting'
  | 'preparing'
  | 'preflop'
  | 'await-flop'
  | 'flop'
  | 'await-turn'
  | 'turn'
  | 'await-river'
  | 'river'
  | 'runout'
  | 'showdown'
  | 'hand-complete'
  | 'paused'
  | 'reviewing'
  | 'closed'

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
  toAmount?: number
  street: Street
  at: number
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
  handNumber: number | null
}

export interface RoomState {
  code: string
  sequence: number
  createdAt: number
  phase: RoomPhase
  phaseBeforePause: RoomPhase | null
  settings: RoomSettings
  hostPlayerId: string
  dealerSeat: number | null
  players: Player[]
  hand: HandState | null
  events: RoomEvent[]
  undo: { playerId: string; expiresAt: number } | null
  correction: { label: string; afterSequence: number } | null
  review: { confirmedPlayerIds: string[]; startedAt: number } | null
  joinsLocked: boolean
  expiresAt?: number
  closedAt?: number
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
