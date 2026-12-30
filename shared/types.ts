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
  ante: number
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
  type:
    'small-blind' | 'big-blind' | 'ante' | 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'all-in' | 'refund'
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
  correction?: { label: string; afterSequence: number } | null
  review?: { confirmedPlayerIds: string[]; startedAt: number } | null
  joinsLocked?: boolean
  expiresAt?: number
  closedAt?: number
}

export type GameCommand =
  | { type: 'set-room-lock'; locked: boolean }
  | { type: 'take-seat'; seat: number }
  | { type: 'sit-out-next' }
  | { type: 'return-next' }
  | { type: 'new-hand' }
  | { type: 'cards-dealt' }
  | { type: 'fold' }
  | { type: 'check' }
  | { type: 'call' }
  | { type: 'raise'; to: number }
  | { type: 'all-in' }
  | { type: 'street-dealt' }
  | { type: 'runout-complete' }
  | { type: 'award-pots'; awards: Array<{ potIndex: number; winnerIds: string[] }> }
  | { type: 'request-rebuy'; amount: number }
  | { type: 'approve-rebuy'; playerId: string }
  | { type: 'leave-seat' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'undo-last-action' }
  | { type: 'host-rewind'; reason: string }
  | { type: 'transfer-host'; playerId: string }
  | { type: 'claim-host' }
  | { type: 'host-fold'; playerId: string; reason: string }
  | { type: 'correct-chips'; fromPlayerId: string; toPlayerId: string; amount: number; reason: string }
  | { type: 'reject-rebuy'; playerId: string }
  | { type: 'begin-review' }
  | { type: 'confirm-result' }
  | { type: 'cancel-review' }
  | { type: 'end-session'; reason?: string }

export interface ClientCommandMessage {
  type: 'command'
  commandId: string
  expectedSequence: number
  command: GameCommand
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

export interface CreateRoomRequest {
  hostName: string
  smallBlind: number
  bigBlind: number
  defaultBuyIn: number
}

export interface JoinRoomRequest {
  name: string
}

export interface SessionResponse extends RoomSession {
  state: RoomState
}
