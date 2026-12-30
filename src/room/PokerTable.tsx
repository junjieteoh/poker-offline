import type { CSSProperties } from 'react'
import { Plus } from 'lucide-react'
import { motion } from 'motion/react'
import { tableIsBetweenHands } from '../../engine/table'
import { formatChips } from '../../shared/format'
import type { HandAction, HandState, Player, RoomPhase, RoomState } from '../../shared/types'
import { AllInPush } from './AllInPush'
import type { Send } from './use-room-connection'

/** Left and top in percent on a phone, clockwise from the player holding it. */
const PHONE_SEATS = [
  [50, 88],
  [16, 80],
  [14, 60],
  [14, 40],
  [16, 20],
  [50, 8],
  [84, 20],
  [86, 40],
  [86, 60],
  [84, 80],
]

function seatPosition(seat: number, mySeat: number | null) {
  const place = (seat - (mySeat ?? 0) + PHONE_SEATS.length) % PHONE_SEATS.length
  const angle = Math.PI / 2 + place * ((Math.PI * 2) / PHONE_SEATS.length)
  return {
    '--seat-left': `${50 + 40 * Math.cos(angle)}%`,
    '--seat-top': `${50 + 43 * Math.sin(angle)}%`,
    '--seat-left-mobile': `${PHONE_SEATS[place][0]}%`,
    '--seat-top-mobile': `${PHONE_SEATS[place][1]}%`,
  } as CSSProperties
}

const headsUpPosition = (isMe: boolean) =>
  ({
    '--seat-left': '50%',
    '--seat-top': isMe ? '88%' : '12%',
    '--seat-left-mobile': '50%',
    '--seat-top-mobile': isMe ? '86%' : '14%',
  }) as CSSProperties

const LAST_ACTION: Partial<Record<HandAction['type'], string>> = {
  check: 'Checked',
  call: 'Called',
  bet: 'Bet',
  raise: 'Raised',
  'all-in': 'All-in',
  fold: 'Folded',
}

export function PokerTable({
  state,
  me,
  send,
  pending,
  shove,
}: {
  shove?: HandAction
  state: RoomState
  me: Player
  send: Send
  pending: boolean
}) {
  const occupied = new Map(
    state.players.filter((player) => player.seat !== null).map((player) => [player.seat, player]),
  )
  const pot = state.hand?.pots.reduce((sum, item) => sum + item.amount, 0) ?? 0
  const actor = state.players.find((player) => player.id === state.hand?.actorPlayerId)
  const dealer = state.players.find((player) => player.id === state.hand?.dealerPlayerId)
  const phaseLabel = phaseName(state.phase)
  const streetIndex = state.hand ? ['preflop', 'flop', 'turn', 'river'].indexOf(state.hand.street) : -1

  return (
    <section
      className={`table-stage ${occupied.size > 6 || me.seat === null ? 'table-stage--crowded' : ''}`}
      aria-label="Poker table"
    >
      <div className="table-felt">
        <div className="felt-line" />
        <div className="table-center">
          {state.hand && state.phase !== 'hand-complete' && (
            <div className="street-progress" aria-label={`Current street: ${state.hand.street}`}>
              {['Pre', 'Flop', 'Turn', 'River'].map((label, index) => (
                <span
                  aria-current={index === streetIndex ? 'step' : undefined}
                  className={index === streetIndex ? 'current' : index < streetIndex ? 'complete' : ''}
                  key={label}
                >
                  {label}
                </span>
              ))}
            </div>
          )}
          <span className="street-label">{phaseLabel}</span>
          {state.hand ? (
            <>
              <div className="pot-lockup">
                <strong className="pot-value">{formatChips(pot)}</strong>
              </div>
              <small>{state.phase === 'hand-complete' ? 'last pot' : 'total pot'}</small>
            </>
          ) : (
            <>
              <strong className="pot-value pot-value--logo">
                {me.seat === null ? 'Take a seat.' : 'Ready when you are.'}
              </strong>
              <small>Physical cards · Virtual chips</small>
            </>
          )}
          {actor && (
            <div className="turn-copy">
              <span className="pulse-dot" /> {actor.id === me.id ? 'Your turn' : `${actor.name} to act`}
            </div>
          )}
          {state.phase === 'preparing' && dealer && (
            <div className="turn-copy">
              {dealer.id === me.id ? 'Deal the cards' : `${dealer.name} is dealing`}
            </div>
          )}
        </div>
      </div>

      {shove && (
        <AllInPush
          key={shove.id}
          name={state.players.find((p) => p.id === shove.playerId)?.name ?? 'Player'}
        />
      )}
      {PHONE_SEATS.map((_, seat) => {
        const player = occupied.get(seat)
        const headsUp = player && occupied.size === 2
        return (
          <div
            className={`seat-wrap ${headsUp ? 'seat-wrap--heads-up' : ''}`}
            style={headsUp ? headsUpPosition(player.id === me.id) : seatPosition(seat, me.seat)}
            data-shoving={player && shove?.playerId === player.id ? true : undefined}
            key={seat}
          >
            {player ? (
              <Seat player={player} state={state} isMe={player.id === me.id} />
            ) : (
              <button
                className="empty-seat"
                disabled={me.seat !== null || pending || !tableIsBetweenHands(state)}
                onClick={() => send({ type: 'take-seat', seat })}
                aria-label={`Take seat ${seat + 1}`}
              >
                <Plus size={17} />
                <span>{seat + 1}</span>
              </button>
            )}
          </div>
        )
      })}
    </section>
  )
}

function Seat({ player, state, isMe }: { player: Player; state: RoomState; isMe: boolean }) {
  const { hand } = state
  const handIsOver = ['hand-complete', 'reviewing', 'closed'].includes(state.phase)
  const bet = (!handIsOver && hand?.streetContributions[player.id]) || 0
  const folded = !handIsOver && hand?.foldedPlayerIds.includes(player.id)
  const isSmallBlind = player.id === hand?.smallBlindPlayerId
  const status = participation(player) ?? (handIsOver ? undefined : lastAction(player, hand))
  const className = [
    'seat',
    bet > 0 && 'seat--has-contribution',
    isMe && 'seat--me',
    player.id === hand?.actorPlayerId && 'seat--active',
    folded && 'seat--folded',
    player.sittingOut && 'seat--out',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <motion.div layout className={className}>
      <span className="seat__avatar">
        {player.name.slice(0, 1).toUpperCase()}
        <i className={`presence ${player.connected ? 'presence--online' : ''}`} />
      </span>
      <div className="seat__content">
        <div className="seat__top">
          <strong>{isMe ? 'You' : player.name}</strong>
          {player.id === hand?.bigBlindPlayerId && <span className="position-badge">BB</span>}
          {isSmallBlind && bet === 0 && <span className="position-badge">SB</span>}
        </div>
        <span className="seat__stack">{formatChips(player.stack)}</span>
        {state.phase === 'waiting' && (
          <small className="seat-number">
            Seat {player.seat! + 1}
            {player.isHost ? ' · Host' : ''}
          </small>
        )}
        {status && <small className="seat__status">{status}</small>}
        {bet > 0 && (
          <span className="seat__contribution">
            {isSmallBlind && <span className="position-badge">SB</span>}
            <strong>{formatChips(bet)}</strong>
          </span>
        )}
      </div>
      {player.id === hand?.dealerPlayerId && <span className="dealer-chip">D</span>}
    </motion.div>
  )
}

function participation(player: Player) {
  if (player.returnNext) return 'Returning next hand'
  if (player.sitOutNext) return 'Sitting out next hand'
  if (player.sittingOut) return 'Sitting out'
}

function lastAction({ id }: Player, hand: HandState | null) {
  const last = hand?.actions.findLast((action) => action.playerId === id && action.type in LAST_ACTION)
  const label = hand?.allInPlayerIds.includes(id) ? 'All-in' : last && LAST_ACTION[last.type]
  if (!last || last.type === 'check' || last.type === 'fold') return label
  return `${label} ${formatChips(last.toAmount ?? last.amount)}`
}

function phaseName(phase: RoomPhase) {
  const names: Record<RoomPhase, string> = {
    waiting: 'Waiting for players',
    preparing: 'Deal physical cards',
    preflop: 'Preflop',
    'await-flop': 'Deal the flop',
    flop: 'Flop',
    'await-turn': 'Deal the turn',
    turn: 'Turn',
    'await-river': 'Deal the river',
    river: 'River',
    runout: 'All-in runout',
    showdown: 'Showdown',
    'hand-complete': 'Hand complete',
    paused: 'Table paused',
    reviewing: 'Reviewing results',
    closed: 'Session closed',
  }
  return names[phase]
}
