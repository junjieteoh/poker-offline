import { formatChips } from '../shared/format'
import type { HandAction, HandState, Player, RoomPhase, RoomState, Street } from '../shared/types'
import { buildPots } from './pots'
import { addQueuedRebuys, applyQueuedChanges, eligibleForNextHand } from './seats'
import { GameError, getPlayer, record, requireHostOrDealer, tableIsBetweenHands } from './table'

export function startNewHand(state: RoomState, actorId: string) {
  if (!tableIsBetweenHands(state)) throw new GameError('Finish the current hand first.')
  requireHostOrDealer(state, actorId)
  const next = structuredClone(state)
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
    dealer = [...active].toSorted((a, b) => a.seat! - b.seat!)[Math.floor(Math.random() * active.length)]
  } else {
    dealer = nextPlayerClockwise(active, next.dealerSeat)
  }
  if (actorId !== state.hostPlayerId && !active.some((player) => player.id === actorId))
    throw new GameError('Take an active seat before starting the hand.')

  const smallBlind = active.length === 2 ? dealer : nextPlayerClockwise(active, dealer.seat!)
  const bigBlind = nextPlayerClockwise(active, smallBlind.seat!)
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
    id: crypto.randomUUID(),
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
  postBlind(next, smallBlind.id, next.settings.smallBlind, 'small-blind')
  postBlind(next, bigBlind.id, next.settings.bigBlind, 'big-blind')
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

function postBlind(state: RoomState, playerId: string, blind: number, type: 'small-blind' | 'big-blind') {
  const amount = Math.min(getPlayer(state, playerId).stack, blind)
  commit(state, playerId, amount)
  pushAction(state.hand!, playerId, type, amount, amount)
}

export function cardsDealt(state: RoomState, actorId: string) {
  if (state.phase !== 'preparing' || !state.hand) throw new GameError('The table is not waiting for cards.')
  requireHostOrDealer(state, actorId)
  const next = structuredClone(state)
  const hand = next.hand!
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

export function act(
  state: RoomState,
  actorId: string,
  type: 'fold' | 'check' | 'call' | 'raise' | 'all-in',
  raiseTo?: number,
) {
  if (!activePhase(state.phase) || !state.hand)
    throw new GameError('The hand is not waiting for a player action.')
  if (state.hand.actorPlayerId !== actorId) throw new GameError('It is not your turn.')
  const next = structuredClone(state)
  const hand = next.hand!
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

export type LegalActions = NonNullable<ReturnType<typeof legalActions>>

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

function markActed(hand: HandState, playerId: string) {
  hand.actedThisStreet[playerId] = true
  hand.actedAtBet[playerId] = hand.currentBet
}

function canPlayerRaise(hand: HandState, playerId: string) {
  if (!hand.actedThisStreet[playerId]) return true
  return hand.currentBet - hand.actedAtBet[playerId] >= hand.minimumRaise
}

function commit(state: RoomState, playerId: string, amount: number) {
  const hand = state.hand!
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
  hand.actions.push({
    id: crypto.randomUUID(),
    playerId,
    type,
    amount,
    toAmount,
    street: hand.street,
    at: Date.now(),
  })
}

function advanceAfterAction(state: RoomState, actorId: string) {
  const hand = state.hand!
  const remaining = nonFoldedIds(hand)
  const actor = getPlayer(state, actorId)
  const action = hand.actions[hand.actions.length - 1]
  const description = describe(actor.name, action)

  if (remaining.length === 1) {
    reconcileUncalled(state)
    hand.pots = buildPots(hand)
    const winner = getPlayer(state, remaining[0])
    const won = hand.pots.reduce((sum, pot) => sum + pot.amount, 0)
    winner.stack += won
    finishHand(state, `${winner.name} won ${formatChips(won)}; everyone else folded.`)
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

function describe(name: string, { type, amount, toAmount = amount }: HandAction) {
  switch (type) {
    case 'fold':
      return `${name} folded.`
    case 'check':
      return `${name} checked.`
    case 'call':
      return `${name} called ${formatChips(amount)}.`
    case 'all-in':
      return `${name} went all-in for ${formatChips(toAmount)}.`
    case 'bet':
      return `${name} bet ${formatChips(toAmount)}.`
    default:
      return `${name} raised to ${formatChips(toAmount)}.`
  }
}

function nextNeedingAction(state: RoomState, afterPlayerId: string) {
  const hand = state.hand!
  const ordered = hand.participantIds.map((id) => getPlayer(state, id)).toSorted((a, b) => a.seat! - b.seat!)
  const after = getPlayer(state, afterPlayerId)
  const candidates = ordered.filter((player) => needsAction(hand, player.id))
  if (candidates.length === 0) return null
  return nextPlayerClockwise(candidates, after.seat!).id
}

function needsAction(hand: HandState, playerId: string) {
  return (
    !hand.foldedPlayerIds.includes(playerId) &&
    !hand.allInPlayerIds.includes(playerId) &&
    (!hand.actedThisStreet[playerId] || hand.streetContributions[playerId] < hand.currentBet)
  )
}

function bettingRoundComplete(state: RoomState) {
  const hand = state.hand!
  return actionablePlayers(state).every(
    (id) => hand.actedThisStreet[id] && hand.streetContributions[id] === hand.currentBet,
  )
}

function reconcileUncalled(state: RoomState) {
  const hand = state.hand!
  const entries = Object.entries(hand.totalContributions).toSorted((a, b) => b[1] - a[1])
  if (entries.length < 2 || entries[0][1] === entries[1][1]) return
  const [playerId, highest] = entries[0]
  const refund = highest - entries[1][1]
  if (refund <= 0) return
  hand.totalContributions[playerId] -= refund
  hand.streetContributions[playerId] = Math.max(0, hand.streetContributions[playerId] - refund)
  getPlayer(state, playerId).stack += refund
  pushAction(hand, playerId, 'refund', refund, hand.streetContributions[playerId])
}

export function streetDealt(state: RoomState, actorId: string) {
  const map: Partial<Record<RoomPhase, Street>> = {
    'await-flop': 'flop',
    'await-turn': 'turn',
    'await-river': 'river',
  }
  const street = map[state.phase]
  if (!street || !state.hand) throw new GameError('The table is not waiting for the next board card.')
  requireHostOrDealer(state, actorId)
  const next = structuredClone(state)
  const hand = next.hand!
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

export function runoutComplete(state: RoomState, actorId: string) {
  if (state.phase !== 'runout' || !state.hand)
    throw new GameError('The table is not waiting for an all-in runout.')
  requireHostOrDealer(state, actorId)
  const next = structuredClone(state)
  next.hand!.street = 'river'
  next.phase = 'showdown'
  return record(next, actorId, 'runout-complete', 'Physical board completed. Choose the winners.')
}

export function awardPots(
  state: RoomState,
  actorId: string,
  awards: Array<{ potIndex: number; winnerIds: string[] }>,
) {
  if (state.phase !== 'showdown' || !state.hand) throw new GameError('The hand is not at showdown.')
  requireHostOrDealer(state, actorId)
  const next = structuredClone(state)
  const hand = next.hand!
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
  finishHand(next, summaries.join(' · '))
  return record(next, actorId, 'showdown-awarded', hand.resultSummary!)
}

function finishHand(state: RoomState, summary: string) {
  state.phase = 'hand-complete'
  state.hand!.actorPlayerId = null
  state.hand!.resultSummary = summary
  addQueuedRebuys(state)
}

function nonFoldedIds(hand: HandState) {
  return hand.participantIds.filter((id) => !hand.foldedPlayerIds.includes(id))
}

function actionablePlayers(state: RoomState) {
  const hand = state.hand!
  return nonFoldedIds(hand).filter((id) => !hand.allInPlayerIds.includes(id))
}

function nextPlayerClockwise(players: Player[], fromSeat: number) {
  const sorted = [...players].toSorted((a, b) => a.seat! - b.seat!)
  return sorted.find((player) => player.seat! > fromSeat) ?? sorted[0]
}

function clockwiseFromDealer(state: RoomState, ids: string[]) {
  const { dealerSeat, settings } = state
  const seatsAfterDealer = (id: string) =>
    (getPlayer(state, id).seat! - dealerSeat! - 1 + settings.maxSeats) % settings.maxSeats
  return ids.toSorted((a, b) => seatsAfterDealer(a) - seatsAfterDealer(b))
}

function activePhase(phase: RoomPhase): phase is Street {
  return phase === 'preflop' || phase === 'flop' || phase === 'turn' || phase === 'river'
}
