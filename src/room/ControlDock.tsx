import type { ReactNode } from 'react'
import { Check, Flag, LoaderCircle, Pause, Play, UserRoundPlus } from 'lucide-react'
import type { LegalActions } from '../../engine/hand'
import { nextHandStatus } from '../../engine/seats'
import { formatChips } from '../../shared/format'
import type { GameCommand } from '../../shared/protocol'
import type { Player, RoomState } from '../../shared/types'
import type { ConnectionState, Send } from './use-room-connection'

/** The bar above the footer. It shows the one thing this player can do now, or who they are waiting for. */
export function ControlDock({
  state,
  me,
  actions,
  connection,
  awaitingAck,
  send,
  openSheet,
}: {
  state: RoomState
  me: Player
  actions: LegalActions | null
  connection: ConnectionState
  awaitingAck: boolean
  send: Send
  openSheet: (sheet: 'results' | 'showdown' | 'raise' | 'rebuy') => void
}) {
  const { phase, hand } = state

  if (phase === 'reviewing' || phase === 'closed')
    return (
      <Waiting
        icon={<Flag size={18} />}
        text={phase === 'closed' ? 'Session closed' : 'Review your final result'}
      >
        <button className="primary-button" onClick={() => openSheet('results')}>
          Results
        </button>
      </Waiting>
    )
  if (awaitingAck)
    return (
      <Waiting
        icon={<LoaderCircle className="spin" size={20} />}
        text={
          connection === 'connected' ? 'Confirming your action…' : 'Reconnecting to confirm your last action…'
        }
        role="status"
      />
    )
  if (connection !== 'connected')
    return (
      <Waiting
        icon={<LoaderCircle className="spin" size={20} />}
        text={connection === 'offline' ? 'You’re offline' : 'Reconnecting to the table…'}
      />
    )
  if (me.seat === null)
    return <Waiting icon={<UserRoundPlus size={21} />} text="Choose an open seat on the table" />
  if (phase === 'paused')
    return (
      <Waiting icon={<Pause size={20} />} text="Table paused by the host">
        {me.isHost && (
          <button className="primary-button" onClick={() => send({ type: 'resume' })}>
            Resume
          </button>
        )}
      </Waiting>
    )

  if (me.isHost || hand?.dealerPlayerId === me.id) {
    const task = dealerTask(state)
    if (task) {
      const { command } = task
      return <DealerTask {...task} onConfirm={() => (command ? send(command) : openSheet('showdown'))} />
    }
  }
  if (actions) return <BettingControls {...{ state, actions, send }} openRaise={() => openSheet('raise')} />
  if (phase !== 'waiting' && phase !== 'hand-complete') return <WaitingForOthers state={state} />

  const next = nextHandStatus(state, me.id)
  if (next.canStart)
    return (
      <div className="next-hand-control">
        <div className="result-summary">
          <span>
            <Check size={13} /> {phase === 'waiting' ? 'Everyone ready?' : 'Hand complete'}
          </span>
          <p>{hand?.resultSummary ?? 'Deal your first hand when everyone is seated.'}</p>
        </div>
        <button className="primary-button" onClick={() => send({ type: 'new-hand' })}>
          <Play size={19} fill="currentColor" /> {phase === 'waiting' ? 'Start first hand' : 'New hand'}
        </button>
      </div>
    )
  return (
    <Waiting text={next.reason}>
      {next.canReturn ? (
        <button className="primary-button" onClick={() => send({ type: 'return-next' })}>
          Return to play
        </button>
      ) : (
        next.needsChips && (
          <button className="primary-button" onClick={() => openSheet('rebuy')}>
            Add chips
          </button>
        )
      )}
    </Waiting>
  )
}

function dealerTask({
  phase,
  hand,
}: RoomState): { label: string; hint: string; command?: GameCommand } | undefined {
  switch (phase) {
    case 'preparing':
      return {
        label: 'Cards dealt',
        hint: `Deal to ${hand.participantIds.length} active players`,
        command: { type: 'cards-dealt' },
      }
    case 'await-flop':
      return {
        label: 'Flop dealt',
        hint: 'Deal 3 flop cards, then continue',
        command: { type: 'street-dealt' },
      }
    case 'await-turn':
      return {
        label: 'Turn dealt',
        hint: 'Deal 1 turn card, then continue',
        command: { type: 'street-dealt' },
      }
    case 'await-river':
      return {
        label: 'River dealt',
        hint: 'Deal 1 river card, then continue',
        command: { type: 'street-dealt' },
      }
    case 'runout':
      return {
        label: 'Choose winners',
        hint: 'Deal the rest of the physical board first',
        command: { type: 'runout-complete' },
      }
    case 'showdown':
      return {
        label: 'Choose winners',
        hint: `${hand.pots.length} pot${hand.pots.length === 1 ? '' : 's'} to award`,
      }
    default:
      return undefined
  }
}

function Waiting({
  icon,
  text,
  role,
  children,
}: {
  icon?: ReactNode
  text: string
  role?: 'status'
  children?: ReactNode
}) {
  return (
    <div className="waiting-control" role={role}>
      {icon}
      <span>{text}</span>
      {children}
    </div>
  )
}

function DealerTask({ label, hint, onConfirm }: { label: string; hint: string; onConfirm: () => void }) {
  return (
    <div className="dealer-task">
      <div>
        <span className="task-kicker">Dealer action</span>
        <strong>{hint}</strong>
      </div>
      <button className="primary-button" onClick={onConfirm}>
        <Check size={19} /> {label}
      </button>
    </div>
  )
}

function BettingControls({
  state,
  actions,
  send,
  openRaise,
}: {
  state: RoomState
  actions: LegalActions
  send: Send
  openRaise: () => void
}) {
  const pot = state.hand!.pots.reduce((sum, { amount }) => sum + amount, 0)
  const raise = state.hand!.currentBet > 0 ? 'Raise' : 'Bet'
  return (
    <div className="action-dock">
      <div className="action-context">
        <div className="action-context__turn">
          <span>
            <i className="pulse-dot" /> Your turn
          </span>
          <strong>{actions.canCheck ? 'Free to check' : `${formatChips(actions.toCall)} to call`}</strong>
        </div>
        <div className="action-context__pot">
          <span>Pot</span>
          <strong>{formatChips(pot)}</strong>
        </div>
      </div>
      <div className="action-buttons">
        <button className="secondary-button action action--fold" onClick={() => send({ type: 'fold' })}>
          Fold
        </button>
        <button
          className="primary-button action action--call"
          onClick={() => send({ type: actions.canCheck ? 'check' : 'call' })}
        >
          {actions.canCheck ? 'Check' : `Call ${formatChips(actions.toCall)}`}
        </button>
        <button
          className="primary-button action action--raise"
          disabled={!actions.canRaise}
          onClick={openRaise}
        >
          {actions.canRaise ? raise : 'No raise'}
        </button>
      </div>
    </div>
  )
}

function WaitingForOthers({ state }: { state: RoomState }) {
  const actor = state.players.find((player) => player.id === state.hand?.actorPlayerId)
  let message = 'Waiting for the physical board'
  if (state.phase === 'showdown') message = 'Dealer is choosing the winner'
  if (state.phase === 'preparing') message = 'Waiting for the dealer to finish dealing'
  if (actor) message = `Waiting for ${actor.name}`
  if (actor && !actor.connected) message = `${actor.name} lost connection. Waiting for them to come back.`
  return (
    <div className="waiting-control waiting-control--detail">
      <span className="pulse-dot" />
      <div>
        <span>{message}</span>
        <small>{state.events.at(-1)?.message}</small>
      </div>
    </div>
  )
}
