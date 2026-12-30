import type { CSSProperties } from 'react'
import { Plus } from 'lucide-react'
import { motion } from 'motion/react'
import { formatChips } from '../../shared/format'
import type { GameCommand } from '../../shared/protocol'
import type { HandAction, Player, RoomPhase, RoomState } from '../../shared/types'
import { AllInPush } from './AllInPush'

const seatPosition = (seat: number, mySeat: number | null, maxSeats: number) => {
  const baseSeat = mySeat ?? 0
  const relative = (seat - baseSeat + maxSeats) % maxSeats
  const angle = Math.PI / 2 + relative * ((Math.PI * 2) / maxSeats)
  const x = Math.cos(angle)
  const y = Math.sin(angle)
  const mobileSeat =
    maxSeats === 10
      ? [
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
        ][relative]
      : null
  return {
    '--seat-left': `${50 + 40 * x}%`,
    '--seat-top': `${50 + 43 * y}%`,
    '--seat-left-mobile': `${mobileSeat?.[0] ?? 50 + 37 * x}%`,
    '--seat-top-mobile': `${mobileSeat?.[1] ?? 48 + 38 * y}%`,
    '--bet-x': `${-x * 54}px`,
    '--bet-y': `${-y * 48}px`,
    '--bet-x-mobile': `${-x * 48}px`,
    '--bet-y-mobile': `${-y * 64}px`,
  } as CSSProperties
}

const headsUpSeatPosition = (isMe: boolean) =>
  ({
    '--seat-left': '50%',
    '--seat-top': isMe ? '88%' : '12%',
    '--seat-left-mobile': '50%',
    '--seat-top-mobile': isMe ? '86%' : '14%',
    '--bet-x': isMe ? '-18px' : '18px',
    '--bet-y': '-67px',
    '--bet-x-mobile': isMe ? '-18px' : '18px',
    '--bet-y-mobile': isMe ? '-80px' : '-100px',
  }) as CSSProperties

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
  send: (command: GameCommand) => boolean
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
                <span className="chip-stack" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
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
      {Array.from({ length: state.settings.maxSeats }, (_, seat) => {
        const player = occupied.get(seat)
        const isActive = player?.id === state.hand?.actorPlayerId
        const isDealer = player?.id === state.hand?.dealerPlayerId
        const completedHand = ['hand-complete', 'reviewing', 'closed'].includes(state.phase)
        const folded = Boolean(!completedHand && player && state.hand?.foldedPlayerIds.includes(player.id))
        const allIn = Boolean(!completedHand && player && state.hand?.allInPlayerIds.includes(player.id))
        const bet =
          !completedHand && player && state.hand ? (state.hand.streetContributions[player.id] ?? 0) : 0
        const isSmallBlind = player?.id === state.hand?.smallBlindPlayerId
        const isBigBlind = player?.id === state.hand?.bigBlindPlayerId
        const lastAction =
          !completedHand && player
            ? [...(state.hand?.actions ?? [])]
                .reverse()
                .find(
                  (action) =>
                    action.playerId === player.id &&
                    ['fold', 'check', 'call', 'bet', 'raise', 'all-in'].includes(action.type),
                )
            : null
        const participation =
          player &&
          (player.returnNext
            ? 'Returning next hand'
            : player.sitOutNext
              ? 'Sitting out next hand'
              : player.sittingOut
                ? 'Sitting out'
                : null)
        const status =
          participation ??
          (folded
            ? 'Folded'
            : allIn
              ? 'All-in'
              : player?.sittingOut
                ? 'Sitting out'
                : lastAction
                  ? (
                      {
                        check: 'Checked',
                        call: 'Called',
                        bet: 'Bet',
                        raise: 'Raised',
                        fold: 'Folded',
                        'all-in': 'All-in',
                      } as const
                    )[lastAction.type as 'check' | 'call' | 'bet' | 'raise' | 'fold' | 'all-in']
                  : null)
        const statusAmount =
          lastAction && ['call', 'bet', 'raise', 'all-in'].includes(lastAction.type)
            ? (lastAction.toAmount ?? lastAction.amount)
            : null
        return (
          <div
            className={`seat-wrap ${occupied.size === 2 && player ? 'seat-wrap--heads-up' : ''}`}
            style={
              player && occupied.size === 2
                ? headsUpSeatPosition(player.id === me.id)
                : seatPosition(seat, me.seat, state.settings.maxSeats)
            }
            data-shoving={player && shove?.playerId === player.id ? true : undefined}
            key={seat}
          >
            {player ? (
              <motion.div
                layout
                className={`seat ${bet > 0 ? 'seat--has-contribution' : ''} ${player.id === me.id ? 'seat--me' : ''} ${isActive ? 'seat--active' : ''} ${folded ? 'seat--folded' : ''} ${player.sittingOut ? 'seat--out' : ''}`}
              >
                <span className="seat__avatar">
                  {player.name.slice(0, 1).toUpperCase()}
                  <i className={`presence ${player.connected ? 'presence--online' : ''}`} />
                </span>
                <div className="seat__content">
                  <div className="seat__top">
                    <strong>{player.id === me.id ? 'You' : player.name}</strong>
                    {isBigBlind && <span className="position-badge">BB</span>}
                    {isSmallBlind && bet === 0 && <span className="position-badge">SB</span>}
                  </div>
                  <span className="seat__stack">{formatChips(player.stack)}</span>
                  {state.phase === 'waiting' && (
                    <small className="seat-number">
                      Seat {seat + 1}
                      {player.isHost ? ' · Host' : ''}
                    </small>
                  )}
                  {status && (
                    <small className="seat__status">
                      {status}
                      {statusAmount ? ` ${formatChips(statusAmount)}` : ''}
                    </small>
                  )}
                  {bet > 0 && (
                    <span className="seat__contribution">
                      {isSmallBlind && <span className="position-badge">SB</span>}
                      <strong>{formatChips(bet)}</strong>
                    </span>
                  )}
                </div>
                {isDealer && <span className="dealer-chip">D</span>}
              </motion.div>
            ) : (
              <button
                className="empty-seat"
                disabled={me.seat !== null || pending || !['waiting', 'hand-complete'].includes(state.phase)}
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
