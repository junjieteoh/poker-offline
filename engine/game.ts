import type {
  GameCommand,
  HandAction,
  HandState,
  Player,
  Pot,
  RoomEvent,
  RoomPhase,
  RoomSettings,
  RoomState,
  Street,
} from '../shared/types'

export class GameError extends Error {}

const now = () => Date.now()
const uid = () => crypto.randomUUID()

const positiveInteger = (value: number, label: string) => {
  if (!Number.isSafeInteger(value) || value <= 0)
    throw new GameError(`${label} must be a positive whole number.`)
}

export function validateSettings(settings: RoomSettings) {
  positiveInteger(settings.smallBlind, 'Small blind')
  positiveInteger(settings.bigBlind, 'Big blind')
  positiveInteger(settings.defaultBuyIn, 'Buy-in')
  if (settings.bigBlind < settings.smallBlind)
    throw new GameError('Big blind must be at least the small blind.')
  if (settings.ante < 0 || !Number.isSafeInteger(settings.ante))
    throw new GameError('Ante must be a whole number.')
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
  const host: Player = {
    id: args.hostId,
    name: cleanName(args.hostName),
    seat: 0,
    stack: args.settings.defaultBuyIn,
    buyIn: args.settings.defaultBuyIn,
    cashOut: 0,
    isHost: true,
    connected: false,
    sittingOut: false,
    sitOutNext: false,
    returnNext: false,
    pendingRebuy: 0,
    queuedRebuy: 0,
  }
  return {
    code: args.code,
    sequence: 0,
    createdAt: now(),
    phase: 'waiting',
    phaseBeforePause: null,
    settings: args.settings,
    hostPlayerId: args.hostId,
    dealerSeat: null,
    players: [host],
    hand: null,
    events: [],
    undo: null,
  }
}

export function cleanName(input: string) {
  const name = input.trim().replace(/\s+/g, ' ').slice(0, 20)
  if (name.length < 1) throw new GameError('Enter a nickname.')
  return name
}

export function addGuest(state: RoomState, playerId: string, nameInput: string): RoomState {
  if (state.phase === 'closed' || state.phase === 'reviewing')
    throw new GameError('This session is ending. Ask the host to start a new table.')
  if (state.joinsLocked)
    throw new GameError('This table is locked. Ask the host to reopen joining in Table menu.')
  if (state.players.length >= 30) throw new GameError('This room has reached its player limit.')
  const name = cleanName(nameInput)
  if (state.players.some((player) => player.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    throw new GameError('That nickname is already being used in this room.')
  }
  const next = structuredClone(state)
  next.players.push({
    id: playerId,
    name,
    seat: null,
    stack: 0,
    buyIn: 0,
    cashOut: 0,
    isHost: false,
    connected: false,
    sittingOut: false,
    sitOutNext: false,
    returnNext: false,
    pendingRebuy: 0,
    queuedRebuy: 0,
  })
  return record(next, playerId, 'player-joined', `${name} joined the room.`)
}

export function applyCommand(state: RoomState, actorId: string, command: GameCommand): RoomState {
  const actor = state.players.find((player) => player.id === actorId)
  if (!actor) throw new GameError('Your player session is no longer in this room.')
  if (state.phase === 'closed') throw new GameError('This session is closed. Its results are read-only.')
  if (command.type === 'set-room-lock') {
    if (actorId !== state.hostPlayerId) throw new GameError('Only the host can change who may join.')
    const next = clone(state)
    next.joinsLocked = command.locked
    return record(
      next,
      actorId,
      'room-access',
      command.locked
        ? 'Joining locked. Existing players can still reconnect.'
        : 'Joining reopened by the host.',
    )
  }
  if (state.phase === 'paused' && !['resume', 'transfer-host', 'claim-host'].includes(command.type))
    throw new GameError('The table is paused.')
  if (
    state.phase === 'reviewing' &&
    ![
      'confirm-result',
      'cancel-review',
      'end-session',
      'correct-chips',
      'transfer-host',
      'claim-host',
    ].includes(command.type)
  )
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
    case 'host-rewind':
    case 'undo-last-action':
      throw new GameError('That action can no longer be undone.')
  }
}

function clone(state: RoomState) {
  return structuredClone(state)
}

function record(state: RoomState, actorId: string | null, type: string, message: string): RoomState {
  state.sequence += 1
  const event: RoomEvent = {
    id: uid(),
    sequence: state.sequence,
    type,
    actorId,
    message,
    at: now(),
    handNumber: state.hand?.number ?? null,
  }
  state.events = [...state.events.slice(-99), event]
  return state
}

function getPlayer(state: RoomState, playerId: string) {
  const player = state.players.find((candidate) => candidate.id === playerId)
  if (!player) throw new GameError('Player was not found.')
  return player
}

function isHostOrDealer(state: RoomState, actorId: string) {
  return actorId === state.hostPlayerId || actorId === state.hand?.dealerPlayerId
}

function requireHostOrDealer(state: RoomState, actorId: string) {
  if (!isHostOrDealer(state, actorId)) throw new GameError('Only the dealer or host can do that.')
}

function tableIsBetweenHands(state: RoomState) {
  return state.phase === 'waiting' || state.phase === 'hand-complete'
}

function takeSeat(state: RoomState, actorId: string, seat: number) {
  if (!tableIsBetweenHands(state)) throw new GameError('Seat changes are available between hands.')
  if (!Number.isInteger(seat) || seat < 0 || seat >= state.settings.maxSeats)
    throw new GameError('Choose an available seat.')
  if (state.players.some((player) => player.seat === seat && player.id !== actorId))
    throw new GameError('That seat was just taken.')
  const next = clone(state)
  const player = getPlayer(next, actorId)
  player.seat = seat
  player.sittingOut = false
  player.sitOutNext = false
  if (player.stack === 0 && player.buyIn === player.cashOut) {
    player.stack = next.settings.defaultBuyIn
    player.buyIn += next.settings.defaultBuyIn
  }
  return record(
    next,
    actorId,
    'seat-taken',
    `${player.name} took seat ${seat + 1} with ${formatChips(player.stack)}.`,
  )
}

function setParticipation(state: RoomState, actorId: string, sittingOut: boolean) {
  const next = clone(state)
  const player = getPlayer(next, actorId)
  if (player.seat === null) throw new GameError('Take a seat first.')
  if (tableIsBetweenHands(next)) {
    player.sittingOut = sittingOut
    player.sitOutNext = false
    player.returnNext = false
  } else if (sittingOut) {
    player.sitOutNext = true
    player.returnNext = false
  } else {
    player.returnNext = true
    player.sitOutNext = false
  }
  return record(
    next,
    actorId,
    sittingOut ? 'sit-out' : 'return',
    `${player.name} will ${sittingOut ? 'sit out' : 'return'} next hand.`,
  )
}

export function eligibleForNextHand(player: Player) {
  const sittingOut = player.returnNext ? false : player.sitOutNext || player.sittingOut
  return player.seat !== null && player.stack + player.queuedRebuy > 0 && !sittingOut
}

export function nextHandStatus(state: RoomState, playerId: string) {
  const player = getPlayer(state, playerId)
  const ready = state.players.filter(eligibleForNextHand)
  const between = tableIsBetweenHands(state)
  const returning = player.returnNext || (!player.sittingOut && !player.sitOutNext)
  const canReturn = player.seat !== null && !returning
  const needsChips = player.seat !== null && player.stack + player.queuedRebuy === 0
  const waitingFor = state.players
    .filter((p) => p.seat !== null && !eligibleForNextHand(p))
    .map(
      (p) =>
        `${p.name} ${p.returnNext || (!p.sittingOut && !p.sitOutNext) ? 'needs chips' : 'is sitting out'}`,
    )
  const reason = canReturn
    ? 'You’re sitting out of the next hand.'
    : needsChips
      ? 'Add chips to play the next hand.'
      : ready.length < 2
        ? waitingFor.length
          ? waitingFor.join(' · ')
          : 'Waiting for another player to take a seat.'
        : !isHostOrDealer(state, playerId)
          ? 'Waiting for the host or dealer to start.'
          : player.seat === null
            ? 'Take a seat to start the next hand.'
            : 'Ready for the next hand.'
  return {
    canStart:
      between &&
      isHostOrDealer(state, playerId) &&
      (playerId === state.hostPlayerId || eligibleForNextHand(player)) &&
      ready.length >= 2,
    canReturn,
    needsChips,
    reason,
  }
}

function nextPlayerClockwise(players: Player[], fromSeat: number) {
  const sorted = [...players].sort((a, b) => (a.seat as number) - (b.seat as number))
  return sorted.find((player) => (player.seat as number) > fromSeat) ?? sorted[0]
}

function startNewHand(state: RoomState, actorId: string) {
  if (!tableIsBetweenHands(state)) throw new GameError('Finish the current hand first.')
  requireHostOrDealer(state, actorId)
  const next = clone(state)
  applyQueuedChanges(next)
  const active = next.players.filter(eligibleForNextHand)
  if (active.length < 2)
    throw new GameError(
      `At least two players must be ready. ${next.players
        .filter((p) => p.seat !== null && !eligibleForNextHand(p))
        .map((p) => `${p.name}: ${p.sittingOut ? 'sitting out' : 'needs chips'}`)
        .join(' · ')}`,
    )

  let dealer: Player
  if (next.dealerSeat === null) {
    dealer = [...active].sort((a, b) => (a.seat as number) - (b.seat as number))[
      Math.floor(Math.random() * active.length)
    ]
  } else {
    dealer = nextPlayerClockwise(active, next.dealerSeat)
  }
  if (actorId !== state.hostPlayerId && !active.some((player) => player.id === actorId))
    throw new GameError('Take an active seat before starting the hand.')

  const smallBlind = active.length === 2 ? dealer : nextPlayerClockwise(active, dealer.seat as number)
  const bigBlind = nextPlayerClockwise(active, smallBlind.seat as number)
  next.dealerSeat = dealer.seat

  const contributions: Record<string, number> = {}
  const streetContributions: Record<string, number> = {}
  const actedThisStreet: Record<string, boolean> = {}
  const actedAtBet: Record<string, number> = {}
  for (const player of active) {
    contributions[player.id] = 0
    streetContributions[player.id] = 0
    actedThisStreet[player.id] = false
    actedAtBet[player.id] = 0
  }

  const hand: HandState = {
    id: uid(),
    number: (next.hand?.number ?? 0) + 1,
    street: 'preflop',
    participantIds: active.map((player) => player.id),
    dealerPlayerId: dealer.id,
    smallBlindPlayerId: smallBlind.id,
    bigBlindPlayerId: bigBlind.id,
    actorPlayerId: null,
    currentBet: next.settings.bigBlind,
    minimumRaise: next.settings.bigBlind,
    totalContributions: contributions,
    streetContributions,
    actedThisStreet,
    actedAtBet,
    foldedPlayerIds: [],
    allInPlayerIds: [],
    actions: [],
    pots: [],
    resultSummary: null,
  }
  next.hand = hand
  for (const player of active) {
    if (next.settings.ante > 0) postForcedBet(next, player.id, next.settings.ante, 'ante')
  }
  postForcedBet(next, smallBlind.id, next.settings.smallBlind, 'small-blind')
  postForcedBet(next, bigBlind.id, next.settings.bigBlind, 'big-blind')
  hand.pots = buildPots(hand)
  if (!state.hand) next.joinsLocked = true
  next.phase = 'preparing'
  return record(
    next,
    actorId,
    'hand-prepared',
    `Hand ${hand.number}: ${dealer.name} is dealing to ${active.length} players.`,
  )
}

function applyQueuedChanges(state: RoomState) {
  for (const player of state.players) {
    if (player.sitOutNext) player.sittingOut = true
    if (player.returnNext) player.sittingOut = false
    player.sitOutNext = false
    player.returnNext = false
  }
  addQueuedRebuys(state)
}

function addQueuedRebuys(state: RoomState) {
  for (const player of state.players) {
    player.stack += player.queuedRebuy
    player.buyIn += player.queuedRebuy
    player.queuedRebuy = 0
  }
}

function postForcedBet(state: RoomState, playerId: string, requested: number, type: HandAction['type']) {
  const hand = state.hand as HandState
  const player = getPlayer(state, playerId)
  const amount = Math.min(player.stack, requested)
  if (amount === 0) return
  player.stack -= amount
  hand.totalContributions[playerId] += amount
  if (type !== 'ante') hand.streetContributions[playerId] += amount
  hand.actions.push({
    id: uid(),
    playerId,
    type,
    amount,
    toAmount: hand.streetContributions[playerId],
    street: hand.street,
    at: now(),
  })
  if (player.stack === 0 && !hand.allInPlayerIds.includes(playerId)) hand.allInPlayerIds.push(playerId)
}

function cardsDealt(state: RoomState, actorId: string) {
  if (state.phase !== 'preparing' || !state.hand) throw new GameError('The table is not waiting for cards.')
  requireHostOrDealer(state, actorId)
  const next = clone(state)
  const hand = next.hand as HandState
  const activeWithChips = actionablePlayers(next)
  if (activeWithChips.length <= 1) {
    hand.currentBet = Math.max(...Object.values(hand.streetContributions))
    const sole = activeWithChips[0]
    if (sole && hand.streetContributions[sole] < hand.currentBet) {
      next.phase = 'preflop'
      hand.actorPlayerId = sole
    } else {
      reconcileUncalled(next)
      hand.pots = buildPots(hand)
      next.phase = 'runout'
      hand.actorPlayerId = null
    }
  } else {
    const startFrom = hand.bigBlindPlayerId
    hand.actorPlayerId = nextNeedingAction(next, startFrom)
    next.phase = 'preflop'
  }
  return record(next, actorId, 'cards-dealt', 'Physical cards dealt. Preflop action started.')
}

function activePhase(phase: RoomPhase): phase is Street {
  return phase === 'preflop' || phase === 'flop' || phase === 'turn' || phase === 'river'
}

function act(
  state: RoomState,
  actorId: string,
  type: 'fold' | 'check' | 'call' | 'raise' | 'all-in',
  raiseTo?: number,
) {
  if (!activePhase(state.phase) || !state.hand)
    throw new GameError('The hand is not waiting for a player action.')
  if (state.hand.actorPlayerId !== actorId) throw new GameError('It is not your turn.')
  const next = clone(state)
  const hand = next.hand as HandState
  const player = getPlayer(next, actorId)
  const contribution = hand.streetContributions[actorId]
  const toCall = Math.max(0, hand.currentBet - contribution)

  if (type === 'fold') {
    hand.foldedPlayerIds.push(actorId)
    markActed(hand, actorId)
    pushAction(hand, actorId, 'fold', 0)
  } else if (type === 'check') {
    if (toCall !== 0) throw new GameError(`There are ${formatChips(toCall)} chips to call.`)
    markActed(hand, actorId)
    pushAction(hand, actorId, 'check', 0)
  } else if (type === 'call') {
    if (toCall === 0) throw new GameError('You can check; there is nothing to call.')
    const amount = Math.min(player.stack, toCall)
    commit(next, actorId, amount)
    markActed(hand, actorId)
    pushAction(
      hand,
      actorId,
      player.stack === 0 ? 'all-in' : 'call',
      amount,
      hand.streetContributions[actorId],
    )
  } else {
    const target = type === 'all-in' ? contribution + player.stack : raiseTo
    if (target === undefined || !Number.isSafeInteger(target))
      throw new GameError('Choose a valid raise amount.')
    const maximum = contribution + player.stack
    if (target > maximum) throw new GameError(`Your maximum is ${formatChips(maximum)}.`)
    if (target <= contribution) throw new GameError('Raise amount must add chips to the pot.')
    if (target <= hand.currentBet) {
      if (type !== 'all-in' || target !== maximum) throw new GameError('That amount is a call, not a raise.')
      const amount = target - contribution
      commit(next, actorId, amount)
      markActed(hand, actorId)
      pushAction(hand, actorId, 'all-in', amount, target)
    } else {
      if (actionablePlayers(next).length <= 1)
        throw new GameError('Everyone else is all-in. You may only call or fold.')
      if (!canPlayerRaise(hand, actorId))
        throw new GameError('Betting was not reopened, so you may only call or fold.')
      const increment = target - hand.currentBet
      const isAllIn = target === maximum
      if (increment < hand.minimumRaise && !isAllIn) {
        throw new GameError(`Minimum raise is to ${formatChips(hand.currentBet + hand.minimumRaise)}.`)
      }
      const amount = target - contribution
      commit(next, actorId, amount)
      hand.currentBet = target
      if (increment >= hand.minimumRaise) hand.minimumRaise = increment
      markActed(hand, actorId)
      pushAction(
        hand,
        actorId,
        isAllIn ? 'all-in' : contribution === 0 && toCall === 0 ? 'bet' : 'raise',
        amount,
        target,
      )
    }
  }

  hand.pots = buildPots(hand)
  return advanceAfterAction(next, actorId)
}

function markActed(hand: HandState, playerId: string) {
  hand.actedThisStreet[playerId] = true
  hand.actedAtBet[playerId] = hand.currentBet
}

function canPlayerRaise(hand: HandState, playerId: string) {
  if (!hand.actedThisStreet[playerId]) return true
  return hand.currentBet - hand.actedAtBet[playerId] >= hand.minimumRaise
}

function commit(state: RoomState, playerId: string, amount: number) {
  const hand = state.hand as HandState
  const player = getPlayer(state, playerId)
  if (amount < 0 || amount > player.stack) throw new GameError('Invalid chip movement.')
  player.stack -= amount
  hand.totalContributions[playerId] += amount
  hand.streetContributions[playerId] += amount
  if (player.stack === 0 && !hand.allInPlayerIds.includes(playerId)) hand.allInPlayerIds.push(playerId)
}

function pushAction(
  hand: HandState,
  playerId: string,
  type: HandAction['type'],
  amount: number,
  toAmount?: number,
) {
  hand.actions.push({ id: uid(), playerId, type, amount, toAmount, street: hand.street, at: now() })
}

function nonFoldedIds(hand: HandState) {
  return hand.participantIds.filter((id) => !hand.foldedPlayerIds.includes(id))
}

function actionablePlayers(state: RoomState) {
  const hand = state.hand as HandState
  return nonFoldedIds(hand).filter((id) => !hand.allInPlayerIds.includes(id))
}

function needsAction(hand: HandState, playerId: string) {
  return (
    !hand.foldedPlayerIds.includes(playerId) &&
    !hand.allInPlayerIds.includes(playerId) &&
    (!hand.actedThisStreet[playerId] || hand.streetContributions[playerId] < hand.currentBet)
  )
}

function nextNeedingAction(state: RoomState, afterPlayerId: string) {
  const hand = state.hand as HandState
  const ordered = hand.participantIds
    .map((id) => getPlayer(state, id))
    .sort((a, b) => (a.seat as number) - (b.seat as number))
  const after = getPlayer(state, afterPlayerId)
  const candidates = ordered.filter((player) => needsAction(hand, player.id))
  if (candidates.length === 0) return null
  return nextPlayerClockwise(candidates, after.seat as number).id
}

function bettingRoundComplete(state: RoomState) {
  const hand = state.hand as HandState
  return actionablePlayers(state).every(
    (id) => hand.actedThisStreet[id] && hand.streetContributions[id] === hand.currentBet,
  )
}

function advanceAfterAction(state: RoomState, actorId: string) {
  const hand = state.hand as HandState
  const remaining = nonFoldedIds(hand)
  const actor = getPlayer(state, actorId)
  const action = hand.actions[hand.actions.length - 1]
  const description =
    action.type === 'fold'
      ? `${actor.name} folded.`
      : action.type === 'check'
        ? `${actor.name} checked.`
        : `${actor.name} ${action.type === 'call' ? 'called' : action.type === 'all-in' ? 'went all-in for' : action.type === 'bet' ? 'bet' : 'raised to'} ${formatChips(action.type === 'call' ? action.amount : (action.toAmount ?? action.amount))}.`

  if (remaining.length === 1) {
    reconcileUncalled(state)
    hand.pots = buildPots(hand)
    const winner = remaining[0]
    const won = hand.pots.reduce((sum, pot) => sum + pot.amount, 0)
    getPlayer(state, winner).stack += won
    hand.resultSummary = `${getPlayer(state, winner).name} won ${formatChips(won)}; everyone else folded.`
    hand.actorPlayerId = null
    state.phase = 'hand-complete'
    addQueuedRebuys(state)
    return record(state, actorId, 'hand-awarded', `${description} ${hand.resultSummary}`)
  }

  const active = actionablePlayers(state)
  // A short all-in blind can leave the bet above what anyone still in the hand has put in.
  const soleMatched =
    active.length === 1 &&
    remaining.every((id) => hand.totalContributions[id] <= hand.totalContributions[active[0]])
  const nextActor = soleMatched ? null : nextNeedingAction(state, actorId)
  if (nextActor) {
    hand.actorPlayerId = nextActor
    return record(state, actorId, `action-${action.type}`, description)
  }

  if (bettingRoundComplete(state) || active.length <= 1) {
    reconcileUncalled(state)
    hand.pots = buildPots(hand)
    hand.actorPlayerId = null
    if (hand.street === 'river') state.phase = 'showdown'
    else if (active.length <= 1) state.phase = 'runout'
    else
      state.phase =
        hand.street === 'preflop' ? 'await-flop' : hand.street === 'flop' ? 'await-turn' : 'await-river'
    return record(state, actorId, 'betting-closed', `${description} Betting closed on the ${hand.street}.`)
  }

  throw new GameError('The betting state could not advance safely.')
}

function reconcileUncalled(state: RoomState) {
  const hand = state.hand as HandState
  const entries = Object.entries(hand.totalContributions).sort((a, b) => b[1] - a[1])
  if (entries.length < 2 || entries[0][1] === entries[1][1]) return
  const [playerId, highest] = entries[0]
  const refund = highest - entries[1][1]
  if (refund <= 0) return
  hand.totalContributions[playerId] -= refund
  hand.streetContributions[playerId] = Math.max(0, hand.streetContributions[playerId] - refund)
  getPlayer(state, playerId).stack += refund
  pushAction(hand, playerId, 'refund', refund, hand.streetContributions[playerId])
}

function streetDealt(state: RoomState, actorId: string) {
  const map: Partial<Record<RoomPhase, Street>> = {
    'await-flop': 'flop',
    'await-turn': 'turn',
    'await-river': 'river',
  }
  const street = map[state.phase]
  if (!street || !state.hand) throw new GameError('The table is not waiting for the next board card.')
  requireHostOrDealer(state, actorId)
  const next = clone(state)
  const hand = next.hand as HandState
  hand.street = street
  hand.currentBet = 0
  hand.minimumRaise = next.settings.bigBlind
  hand.actorPlayerId = null
  for (const id of hand.participantIds) {
    hand.streetContributions[id] = 0
    hand.actedThisStreet[id] = false
    hand.actedAtBet[id] = 0
  }
  const actionable = actionablePlayers(next)
  if (actionable.length <= 1) {
    next.phase = street === 'river' ? 'showdown' : 'runout'
  } else {
    hand.actorPlayerId = nextNeedingAction(next, hand.dealerPlayerId)
    next.phase = street
  }
  return record(next, actorId, `${street}-dealt`, `Physical ${street} dealt.`)
}

function runoutComplete(state: RoomState, actorId: string) {
  if (state.phase !== 'runout' || !state.hand)
    throw new GameError('The table is not waiting for an all-in runout.')
  requireHostOrDealer(state, actorId)
  const next = clone(state)
  ;(next.hand as HandState).street = 'river'
  next.phase = 'showdown'
  return record(next, actorId, 'runout-complete', 'Physical board completed. Choose the winners.')
}

function awardPots(
  state: RoomState,
  actorId: string,
  awards: Array<{ potIndex: number; winnerIds: string[] }>,
) {
  if (state.phase !== 'showdown' || !state.hand) throw new GameError('The hand is not at showdown.')
  requireHostOrDealer(state, actorId)
  const next = clone(state)
  const hand = next.hand as HandState
  hand.pots = buildPots(hand)
  if (awards.length !== hand.pots.length) throw new GameError('Choose winners for every pot.')
  const byIndex = new Map(awards.map((award) => [award.potIndex, award.winnerIds]))
  const summaries: string[] = []
  hand.pots.forEach((pot, index) => {
    const winners = [...new Set(byIndex.get(index) ?? [])]
    if (winners.length === 0) throw new GameError(`Choose a winner for pot ${index + 1}.`)
    if (winners.some((id) => !pot.eligiblePlayerIds.includes(id)))
      throw new GameError(`A selected player is not eligible for pot ${index + 1}.`)
    const share = Math.floor(pot.amount / winners.length)
    let remainder = pot.amount % winners.length
    const orderedWinners = clockwiseFromDealer(next, winners)
    for (const winnerId of orderedWinners) {
      getPlayer(next, winnerId).stack += share + (remainder > 0 ? 1 : 0)
      remainder = Math.max(0, remainder - 1)
    }
    summaries.push(
      `${orderedWinners.map((id) => getPlayer(next, id).name).join(' & ')} won ${formatChips(pot.amount)}`,
    )
  })
  hand.actorPlayerId = null
  hand.resultSummary = summaries.join(' · ')
  next.phase = 'hand-complete'
  addQueuedRebuys(next)
  return record(next, actorId, 'showdown-awarded', hand.resultSummary)
}

function clockwiseFromDealer(state: RoomState, ids: string[]) {
  const dealerSeat = state.dealerSeat ?? -1
  return ids
    .map((id) => getPlayer(state, id))
    .sort((a, b) => {
      const rawDistanceA =
        ((a.seat as number) - dealerSeat + state.settings.maxSeats) % state.settings.maxSeats
      const rawDistanceB =
        ((b.seat as number) - dealerSeat + state.settings.maxSeats) % state.settings.maxSeats
      const distanceA = rawDistanceA === 0 ? state.settings.maxSeats : rawDistanceA
      const distanceB = rawDistanceB === 0 ? state.settings.maxSeats : rawDistanceB
      return distanceA - distanceB
    })
    .map((player) => player.id)
}

// Only players still in the hand split a pot. Folded chips fill the pots they reach.
export function buildPots(hand: HandState): Pot[] {
  const contributions = Object.entries(hand.totalContributions).filter(([, amount]) => amount > 0)
  const live = contributions.filter(([id]) => !hand.foldedPlayerIds.includes(id))
  const levels = [...new Set(live.map(([, amount]) => amount))].sort((a, b) => a - b)
  return levels.map((level, index) => {
    const from = levels[index - 1] ?? 0
    const to = index === levels.length - 1 ? Infinity : level
    return {
      amount: contributions.reduce((sum, [, amount]) => sum + Math.max(0, Math.min(amount, to) - from), 0),
      eligiblePlayerIds: live.filter(([, amount]) => amount >= level).map(([id]) => id),
    }
  })
}

function requestRebuy(state: RoomState, actorId: string, amount: number) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new GameError('Enter a valid rebuy amount.')
  const next = clone(state)
  const player = getPlayer(next, actorId)
  if (player.seat === null) throw new GameError('Take a seat before requesting more chips.')
  if (player.pendingRebuy > 0 || player.queuedRebuy > 0)
    throw new GameError('Your rebuy is already waiting to be added.')
  if (amount < next.settings.minBuyIn || amount > next.settings.maxBuyIn)
    throw new GameError('Rebuy is outside the table limits.')
  player.pendingRebuy = amount
  return record(
    next,
    actorId,
    'rebuy-requested',
    `${player.name} requested ${formatChips(amount)} more chips.`,
  )
}

function approveRebuy(state: RoomState, actorId: string, playerId: string) {
  if (actorId !== state.hostPlayerId) throw new GameError('Only the host can approve rebuys.')
  const next = clone(state)
  const player = getPlayer(next, playerId)
  if (player.pendingRebuy <= 0) throw new GameError('That player has no pending rebuy.')
  const amount = player.pendingRebuy
  player.pendingRebuy = 0
  if (tableIsBetweenHands(next)) {
    player.stack += amount
    player.buyIn += amount
  } else {
    player.queuedRebuy += amount
  }
  return record(
    next,
    actorId,
    'rebuy-approved',
    `${player.name} received ${formatChips(amount)} more chips${tableIsBetweenHands(next) ? '.' : ' after the current hand.'}`,
  )
}

function leaveSeat(state: RoomState, actorId: string) {
  if (!tableIsBetweenHands(state)) throw new GameError('Cash out after the current hand.')
  const next = clone(state)
  const player = getPlayer(next, actorId)
  if (player.pendingRebuy || player.queuedRebuy)
    throw new GameError('Resolve the pending rebuy before cashing out.')
  const amount = player.stack
  player.cashOut += amount
  player.stack = 0
  player.seat = null
  player.sittingOut = false
  return record(next, actorId, 'cash-out', `${player.name} left the seat with ${formatChips(amount)}.`)
}

function pause(state: RoomState, actorId: string) {
  if (actorId !== state.hostPlayerId) throw new GameError('Only the host can pause the table.')
  if (state.phase === 'paused') return state
  const next = clone(state)
  next.phaseBeforePause = next.phase
  next.phase = 'paused'
  return record(next, actorId, 'paused', 'The host paused the table.')
}

function resume(state: RoomState, actorId: string) {
  if (actorId !== state.hostPlayerId) throw new GameError('Only the host can resume the table.')
  if (state.phase !== 'paused' || !state.phaseBeforePause) throw new GameError('The table is not paused.')
  const resumePhase = state.phaseBeforePause
  const next = clone(state)
  next.phase = resumePhase
  next.phaseBeforePause = null
  return record(next, actorId, 'resumed', 'The host resumed the table.')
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

export function legalActions(state: RoomState, playerId: string) {
  const hand = state.hand
  const player = state.players.find((candidate) => candidate.id === playerId)
  if (!hand || !player || hand.actorPlayerId !== playerId || !activePhase(state.phase)) return null
  const contribution = hand.streetContributions[playerId]
  const toCall = Math.max(0, hand.currentBet - contribution)
  const maximumTo = contribution + player.stack
  const canRaise =
    maximumTo > hand.currentBet && actionablePlayers(state).length > 1 && canPlayerRaise(hand, playerId)
  return {
    toCall: Math.min(toCall, player.stack),
    canCheck: toCall === 0,
    canCall: toCall > 0,
    canRaise,
    minimumRaiseTo: canRaise ? Math.min(maximumTo, hand.currentBet + hand.minimumRaise) : null,
    maximumTo,
  }
}

export function formatChips(value: number) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value)
}

function requireHost(state: RoomState, actorId: string) {
  if (state.hostPlayerId !== actorId) throw new GameError('Only the host can do that.')
}
function requireReason(reason: string) {
  if (reason.trim().length < 8 || reason.length > 200)
    throw new GameError('Explain the correction in 8–200 characters.')
}
function transferHost(state: RoomState, actorId: string, playerId: string) {
  requireHost(state, actorId)
  const target = getPlayer(state, playerId)
  if (target.id === actorId || !target.connected || target.seat === null)
    throw new GameError('Choose another connected, seated player.')
  const next = clone(state)
  for (const player of next.players) player.isHost = player.id === playerId
  next.hostPlayerId = playerId
  return record(
    next,
    actorId,
    'host-transferred',
    `${getPlayer(state, actorId).name} made ${target.name} the host.`,
  )
}
function claimHost(state: RoomState, actorId: string) {
  const host = getPlayer(state, state.hostPlayerId)
  if (host.connected || !host.disconnectedAt || now() - host.disconnectedAt < 60000)
    throw new GameError('Host recovery is available after the host has been disconnected for one minute.')
  const actor = getPlayer(state, actorId)
  if (actor.seat === null || !actor.connected)
    throw new GameError('Only a connected, seated player can recover the table.')
  const next = clone(state)
  for (const player of next.players) player.isHost = player.id === actorId
  next.hostPlayerId = actorId
  return record(next, actorId, 'host-recovered', `${actor.name} became host after ${host.name} disconnected.`)
}
function hostFold(state: RoomState, actorId: string, playerId: string, reason: string) {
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
function correctChips(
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
  const next = clone(state)
  const from = getPlayer(next, command.fromPlayerId),
    to = getPlayer(next, command.toPlayerId)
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
function rejectRebuy(state: RoomState, actorId: string, playerId: string) {
  requireHost(state, actorId)
  const next = clone(state),
    player = getPlayer(next, playerId)
  if (!player.pendingRebuy) throw new GameError('No pending request to decline.')
  player.pendingRebuy = 0
  return record(next, actorId, 'rebuy-declined', `Host declined ${player.name}’s rebuy request.`)
}
function beginReview(state: RoomState, actorId: string) {
  requireHost(state, actorId)
  if (!tableIsBetweenHands(state)) throw new GameError('Finish the current hand before reviewing results.')
  if (state.players.some((player) => player.pendingRebuy))
    throw new GameError('Approve or decline pending rebuys first.')
  const next = clone(state)
  applyQueuedChanges(next)
  if (!roomChipBalance(next).balanced)
    throw new GameError('Chip totals must balance before ending the session.')
  next.phase = 'reviewing'
  next.review = { confirmedPlayerIds: [], startedAt: now() }
  return record(
    next,
    actorId,
    'review-started',
    'Host opened final results for everyone to review. Play is on hold.',
  )
}
function confirmResult(state: RoomState, actorId: string) {
  if (state.phase !== 'reviewing' || !state.review) throw new GameError('Results are not being reviewed yet.')
  if (!getPlayer(state, actorId).buyIn) throw new GameError('Only players with a buy-in need to confirm.')
  if (state.review.confirmedPlayerIds.includes(actorId)) return state
  const next = clone(state)
  next.review!.confirmedPlayerIds.push(actorId)
  return record(
    next,
    actorId,
    'result-confirmed',
    `${getPlayer(state, actorId).name} confirmed their final result.`,
  )
}
function cancelReview(state: RoomState, actorId: string) {
  requireHost(state, actorId)
  if (state.phase !== 'reviewing') throw new GameError('The session is not in review.')
  const next = clone(state)
  next.review = null
  next.phase = next.hand ? 'hand-complete' : 'waiting'
  return record(
    next,
    actorId,
    'review-cancelled',
    'Host resumed play. Previous result confirmations were cleared.',
  )
}
function endSession(state: RoomState, actorId: string, reason?: string) {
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
  const next = clone(state)
  for (const player of next.players) {
    player.cashOut += player.stack
    player.stack = 0
    player.seat = null
    player.pendingRebuy = 0
    player.queuedRebuy = 0
  }
  next.phase = 'closed'
  next.closedAt = now()
  next.undo = null
  next.correction = null
  return record(
    next,
    actorId,
    'session-closed',
    `Session closed. All remaining stacks were recorded as cash-outs.${missing.length ? ` Unconfirmed: ${missing.map((p) => p.name).join(', ')}. Host note: ${reason!.trim()}` : ' Everyone confirmed their result.'}`,
  )
}
