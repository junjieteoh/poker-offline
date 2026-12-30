import { Check, LoaderCircle } from 'lucide-react'
import { legalActions } from '../../engine/hand'
import { formatChips } from '../../shared/format'
import type { GameCommand } from '../../shared/protocol'
import type { Player, RoomState } from '../../shared/types'

export function DealerTask({
  task,
  pending,
  onConfirm,
}: {
  task: { label: string; hint: string }
  pending: boolean
  onConfirm: () => void
}) {
  return (
    <div className="dealer-task">
      <div>
        <span className="task-kicker">Dealer action</span>
        <strong>{task.hint}</strong>
      </div>
      <button disabled={pending} onClick={onConfirm}>
        {pending ? <LoaderCircle className="spin" size={18} /> : <Check size={19} />} {task.label}
      </button>
    </div>
  )
}

export function ActionDock({
  state,
  actions,
  pending,
  send,
  openRaise,
}: {
  state: RoomState
  actions: NonNullable<ReturnType<typeof legalActions>>
  pending: boolean
  send: (command: GameCommand) => boolean
  openRaise: () => void
}) {
  const pot = state.hand?.pots.reduce((sum, item) => sum + item.amount, 0) ?? 0
  return (
    <div className="action-dock">
      <div className="action-context">
        <div className="action-context__turn">
          <span>
            <i className="pulse-dot" /> Your turn
          </span>
          <strong>{actions.toCall > 0 ? `${formatChips(actions.toCall)} to call` : 'Free to check'}</strong>
        </div>
        <div className="action-context__pot">
          <span>Pot</span>
          <strong>{formatChips(pot)}</strong>
        </div>
      </div>
      <div className="action-buttons">
        <button className="action action--fold" disabled={pending} onClick={() => send({ type: 'fold' })}>
          Fold
        </button>
        <button
          className="action action--call"
          disabled={pending}
          onClick={() => send(actions.canCheck ? { type: 'check' } : { type: 'call' })}
        >
          {actions.canCheck ? 'Check' : `Call ${formatChips(actions.toCall)}`}
        </button>
        <button className="action action--raise" disabled={pending || !actions.canRaise} onClick={openRaise}>
          {actions.canRaise ? (state.hand?.currentBet ? 'Raise' : 'Bet') : 'No raise'}
        </button>
      </div>
    </div>
  )
}

export function WaitingState({ state, me }: { state: RoomState; me: Player }) {
  const actor = state.players.find((player) => player.id === state.hand?.actorPlayerId)
  const message =
    state.phase === 'showdown'
      ? 'Dealer is choosing the winner'
      : state.phase === 'preparing'
        ? 'Waiting for the dealer to finish dealing'
        : state.phase.startsWith('await-') || state.phase === 'runout'
          ? 'Waiting for the physical board'
          : actor
            ? `Waiting for ${actor.name}`
            : state.players.filter((player) => player.seat !== null).length < 2
              ? 'Waiting for another player'
              : me.sittingOut
                ? 'You’re sitting out'
                : 'Waiting for the next hand'
  return (
    <div className="waiting-control waiting-control--detail">
      <span className="pulse-dot" />
      <div>
        <span>
          {actor && !actor.connected ? `${actor.name} disconnected — waiting to reconnect` : message}
        </span>
        <small>{state.events[state.events.length - 1]?.message}</small>
      </div>
    </div>
  )
}
