import { formatChips } from '../shared/format'
import { STREETS, type HandAction, type HandState, type Player, type RoomState } from '../shared/types'
import { buildPots } from './pots'
import { addQueuedRebuys, applyQueuedChanges, clockwise, eligibleForNextHand, seated } from './seats'
import { BETWEEN_HANDS, GameError, getPlayer, handOf, type CommandOf, type Rules } from './table'

type Bet = CommandOf<'fold' | 'check' | 'call' | 'raise' | 'all-in'>

const AFTER_STREET = {
  preflop: 'await-flop',
  flop: 'await-turn',
  turn: 'await-river',
  river: 'showdown',
} as const

function startHand(state: RoomState, actor: Player) {
  applyQueuedChanges(state)
  const active = seated(state).filter(eligibleForNextHand)
  if (active.length < 2) {
    const notReady = seated(state).filter((player) => !active.includes(player))
    const reasons = notReady.map((p) => `${p.name}: ${p.sittingOut ? 'sitting out' : 'needs chips'}`)
    throw new GameError(`At least two players must be ready. ${reasons.join(' · ')}`)
  }
  if (actor.id !== state.hostPlayerId && !active.some(({ id }) => id === actor.id))
    throw new GameError('Take an active seat before starting the hand.')

  const first = state.dealerSeat === null ? Math.floor(Math.random() * active.length) : 0
  const dealer = clockwise(active, state.dealerSeat)[first]
  const others = clockwise(active, dealer.seat)
  const [small, big] = active.length === 2 ? [dealer, others[0]] : others
  const { smallBlind, bigBlind } = state.settings
  const each = <T>(value: T) => Object.fromEntries(active.map(({ id }) => [id, value]))

  const hand: HandState = {
    id: crypto.randomUUID(),
    number: (state.hand?.number ?? 0) + 1,
    street: 'preflop',
    participantIds: active.map(({ id }) => id),
    dealerPlayerId: dealer.id,
    smallBlindPlayerId: small.id,
    bigBlindPlayerId: big.id,
    actorPlayerId: null,
    currentBet: bigBlind,
    minimumRaise: bigBlind,
    totalContributions: each(0),
    streetContributions: each(0),
    actedThisStreet: each(false),
    actedAtBet: each(0),
    foldedPlayerIds: [],
    allInPlayerIds: [],
    actions: [],
    pots: [],
    resultSummary: null,
  }
  moveChips(hand, small, 'small-blind', Math.min(small.stack, smallBlind))
  moveChips(hand, big, 'big-blind', Math.min(big.stack, bigBlind))
  hand.pots = buildPots(hand)
  if (!state.hand) state.joinsLocked = true
  state.dealerSeat = dealer.seat
  state.hand = hand
  state.phase = 'preparing'
  return `Hand ${hand.number}: ${dealer.name} is dealing to ${active.length} players.`
}

function dealCards(state: RoomState) {
  const hand = handOf(state)
  // With one player left to act, the bet to match is what a short all-in blind really put in.
  if (ableToBet(hand).length <= 1) hand.currentBet = Math.max(...Object.values(hand.streetContributions))
  passTheTurn(state, hand, hand.bigBlindPlayerId)
  return 'Physical cards dealt. Preflop action started.'
}

function dealStreet(state: RoomState) {
  const hand = handOf(state)
  hand.street = STREETS[STREETS.indexOf(hand.street) + 1]
  hand.currentBet = 0
  hand.minimumRaise = state.settings.bigBlind
  for (const id of hand.participantIds) {
    hand.streetContributions[id] = 0
    hand.actedThisStreet[id] = false
    hand.actedAtBet[id] = 0
  }
  passTheTurn(state, hand, hand.dealerPlayerId)
  return `Physical ${hand.street} dealt.`
}

export type LegalActions = NonNullable<ReturnType<typeof legalActions>>

/** What this player may do now, or null when it is not their turn. */
export function legalActions({ phase, hand, players }: RoomState, playerId: string) {
  const player = players.find(({ id }) => id === playerId)
  if (!player || hand?.actorPlayerId !== playerId || hand.street !== phase) return null
  const { currentBet, minimumRaise, streetContributions, actedThisStreet, actedAtBet } = hand
  const toCall = currentBet - streetContributions[playerId]
  const maximumTo = streetContributions[playerId] + player.stack
  // A short all-in does not reopen the betting for players who already acted.
  const isOpen = !actedThisStreet[playerId] || currentBet - actedAtBet[playerId] >= minimumRaise
  const canRaise = isOpen && maximumTo > currentBet && ableToBet(hand).length > 1
  return {
    toCall: Math.min(toCall, player.stack),
    canCheck: toCall === 0,
    canRaise,
    minimumRaiseTo: canRaise ? Math.min(maximumTo, currentBet + minimumRaise) : null,
    maximumTo,
  }
}

/** The total this player wants in front of them, if the rules allow it. */
function targetOf(bet: Bet, hand: HandState, placed: number, { maximumTo }: LegalActions) {
  const { currentBet } = hand
  switch (bet.type) {
    case 'fold':
      return placed
    case 'check':
      if (currentBet > placed)
        throw new GameError(`There are ${formatChips(currentBet - placed)} chips to call.`)
      return placed
    case 'call':
      if (currentBet === placed) throw new GameError('You can check; there is nothing to call.')
      return Math.min(currentBet, maximumTo)
    case 'raise':
      if (bet.to > maximumTo) throw new GameError(`Your maximum is ${formatChips(maximumTo)}.`)
      if (bet.to <= currentBet) throw new GameError('That amount is a call, not a raise.')
      return bet.to
    case 'all-in':
      return maximumTo
  }
}

export function act(state: RoomState, player: Player, bet: Bet) {
  const hand = handOf(state)
  const legal = legalActions(state, player.id)
  if (!legal) throw new GameError('It is not your turn.')
  const placed = hand.streetContributions[player.id]
  const target = targetOf(bet, hand, placed, legal)
  const raiseBy = target - hand.currentBet
  const isOpening = hand.currentBet === 0
  if (raiseBy > 0) {
    if (ableToBet(hand).length <= 1)
      throw new GameError('Everyone else is all-in. You may only call or fold.')
    if (legal.minimumRaiseTo === null)
      throw new GameError('Betting was not reopened, so you may only call or fold.')
    if (target < legal.minimumRaiseTo)
      throw new GameError(`Minimum raise is to ${formatChips(legal.minimumRaiseTo)}.`)
    hand.minimumRaise = Math.max(hand.minimumRaise, raiseBy)
    hand.currentBet = target
  }
  if (bet.type === 'fold') hand.foldedPlayerIds.push(player.id)
  hand.actedThisStreet[player.id] = true
  hand.actedAtBet[player.id] = hand.currentBet

  const called = bet.type === 'raise' && isOpening ? 'bet' : bet.type
  const type = target === legal.maximumTo ? 'all-in' : called
  moveChips(hand, player, type, target - placed)
  return describe(player.name, type, target, target - placed) + passTheTurn(state, hand, player.id)
}

function describe(name: string, type: Bet['type'] | 'bet', target: number, added: number) {
  switch (type) {
    case 'fold':
      return `${name} folded.`
    case 'check':
      return `${name} checked.`
    case 'call':
      return `${name} called ${formatChips(added)}.`
    case 'all-in':
      return `${name} went all-in for ${formatChips(target)}.`
    case 'bet':
      return `${name} bet ${formatChips(target)}.`
    case 'raise':
      return `${name} raised to ${formatChips(target)}.`
  }
}

function moveChips(hand: HandState, player: Player, type: HandAction['type'], amount: number) {
  const { id: playerId } = player
  player.stack -= amount
  hand.totalContributions[playerId] += amount
  hand.streetContributions[playerId] += amount
  if (player.stack === 0) hand.allInPlayerIds.push(playerId)
  hand.actions.push({
    id: crypto.randomUUID(),
    playerId,
    type,
    amount: Math.abs(amount),
    street: hand.street,
  })
}

/** Gives the turn to the next player who still has to act. If there is none, it closes the betting. */
function passTheTurn(state: RoomState, hand: HandState, afterPlayerId: string) {
  const { totalContributions: paid, streetContributions, actedThisStreet, currentBet } = hand
  const live = stillIn(hand)
  const able = ableToBet(hand)
  // A short all-in blind can leave the bet above what anyone still in the hand has put in.
  const nothingToCall = able.length === 1 && live.every((id) => paid[id] <= paid[able[0]])
  const waitingOn = nothingToCall
    ? []
    : able.filter((id) => !actedThisStreet[id] || streetContributions[id] < currentBet)
  const next = clockwise(seated(state), getPlayer(state, afterPlayerId).seat).find(({ id }) =>
    waitingOn.includes(id),
  )
  hand.actorPlayerId = next?.id ?? null
  if (!next) returnUncalledBet(state, hand)
  hand.pots = buildPots(hand)
  if (next) {
    state.phase = hand.street
    return ''
  }
  if (live.length === 1) {
    const winner = getPlayer(state, live[0])
    const won = hand.pots.reduce((sum, { amount }) => sum + amount, 0)
    winner.stack += won
    return ` ${finishHand(state, hand, `${winner.name} won ${formatChips(won)}; everyone else folded.`)}`
  }
  state.phase = able.length <= 1 && hand.street !== 'river' ? 'runout' : AFTER_STREET[hand.street]
  return ` Betting closed on the ${hand.street}.`
}

function returnUncalledBet(state: RoomState, hand: HandState) {
  const [[id, most], [, second]] = Object.entries(hand.totalContributions).toSorted(([, a], [, b]) => b - a)
  if (most > second) moveChips(hand, getPlayer(state, id), 'refund', second - most)
}

function awardPots(state: RoomState, _: Player, { awards }: CommandOf<'award-pots'>) {
  const hand = handOf(state)
  if (awards.length !== hand.pots.length) throw new GameError('Choose winners for every pot.')
  const summaries = hand.pots.map(({ amount, eligiblePlayerIds }, index) => {
    const ids = awards.find(({ potIndex }) => potIndex === index)?.winnerIds
    if (!ids) throw new GameError(`Choose a winner for pot ${index + 1}.`)
    if (ids.some((id) => !eligiblePlayerIds.includes(id)))
      throw new GameError(`A selected player is not eligible for pot ${index + 1}.`)
    const winners = clockwise(seated(state), state.dealerSeat).filter(({ id }) => ids.includes(id))
    winners.forEach((winner, place) => {
      const oddChip = place < amount % winners.length ? 1 : 0
      winner.stack += Math.floor(amount / winners.length) + oddChip
    })
    return `${winners.map(({ name }) => name).join(' & ')} won ${formatChips(amount)}`
  })
  return finishHand(state, hand, summaries.join(' · '))
}

function finishHand(state: RoomState, hand: HandState, summary: string) {
  state.phase = 'hand-complete'
  hand.resultSummary = summary
  addQueuedRebuys(state)
  return summary
}

const stillIn = (hand: HandState) => hand.participantIds.filter((id) => !hand.foldedPlayerIds.includes(id))
const ableToBet = (hand: HandState) => stillIn(hand).filter((id) => !hand.allInPlayerIds.includes(id))

const bet = { during: STREETS, otherwise: 'The hand is not waiting for a player action.', run: act }

export const handRules = {
  'new-hand': {
    by: 'dealer',
    during: BETWEEN_HANDS,
    otherwise: 'Finish the current hand first.',
    run: startHand,
  },
  'cards-dealt': {
    by: 'dealer',
    during: ['preparing'],
    otherwise: 'The table is not waiting for cards.',
    run: dealCards,
  },
  fold: bet,
  check: bet,
  call: bet,
  raise: bet,
  'all-in': bet,
  'street-dealt': {
    by: 'dealer',
    during: ['await-flop', 'await-turn', 'await-river'],
    otherwise: 'The table is not waiting for the next board card.',
    run: dealStreet,
  },
  'runout-complete': {
    by: 'dealer',
    during: ['runout'],
    otherwise: 'The table is not waiting for an all-in runout.',
    run(state) {
      handOf(state).street = 'river'
      state.phase = 'showdown'
      return 'Physical board completed. Choose the winners.'
    },
  },
  'award-pots': {
    by: 'dealer',
    during: ['showdown'],
    otherwise: 'The hand is not at showdown.',
    run: awardPots,
  },
} satisfies Partial<Rules>
