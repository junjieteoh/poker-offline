import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  CircleDollarSign,
  Clock3,
  Flag,
  LoaderCircle,
  Menu,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Share2,
  UserRoundPlus,
  WifiOff,
  X,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { legalActions } from '../../engine/hand'
import { nextHandStatus } from '../../engine/seats'
import { formatChips } from '../../shared/format'
import type { GameCommand } from '../../shared/protocol'
import type { RoomSession } from '../../shared/types'
import { Brand } from '../components/Brand'
import { Sheet } from '../components/Sheet'
import { PokerTable } from './PokerTable'
import { DealerTask, ActionDock, WaitingState } from './controls'
import { useAllIn } from './use-all-in'
import { useRoomConnection, type ConnectionState } from './use-room-connection'
import { useTurnAlert } from './use-turn-alert'
import { LedgerSheet } from '../sheets/LedgerSheet'
import { ManagePanel } from '../sheets/ManagePanel'
import { MenuSheet } from '../sheets/MenuSheet'
import { RaiseSheet } from '../sheets/RaiseSheet'
import { RebuySheet } from '../sheets/RebuySheet'
import { ResultsPanel } from '../sheets/ResultsPanel'
import { ShareSheet } from '../sheets/ShareSheet'
import { ShowdownSheet } from '../sheets/ShowdownSheet'

export function LiveRoom({
  session,
  onInvalidSession,
  onExit,
}: {
  session: RoomSession
  onInvalidSession: () => void
  onExit: () => void
}) {
  const stableInvalid = useCallback(onInvalidSession, [onInvalidSession])
  const {
    state,
    connection,
    pending: awaitingAck,
    notice,
    error,
    clearError,
    send,
  } = useRoomConnection(session, stableInvalid)
  const pending = awaitingAck || connection !== 'connected'
  const turnAlert = useTurnAlert(state, session.playerId)
  const chips = useAllIn(state, connection === 'connected', session.playerId)
  const [sheet, setSheet] = useState<
    'share' | 'ledger' | 'menu' | 'raise' | 'showdown' | 'rebuy' | 'manage' | 'results' | null
  >(null)
  const reviewPhase = state?.phase === 'reviewing' || state?.phase === 'closed'
  useEffect(() => {
    if (state?.phase === 'reviewing' || state?.phase === 'closed') setSheet('results')
  }, [state?.phase])
  const [, refreshUndoClock] = useState(0)

  useEffect(() => {
    if (!('wakeLock' in navigator)) return
    let disposed = false
    let lock: { release: () => Promise<void> } | null = null
    const request = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const next = await (
          navigator as Navigator & { wakeLock: { request: () => Promise<{ release: () => Promise<void> }> } }
        ).wakeLock.request()
        if (disposed) await next.release()
        else lock = next
      } catch {
        /* optional */
      }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', request)
      void lock?.release()
    }
  }, [])

  useEffect(() => {
    if (!state?.undo) return
    const timer = window.setTimeout(
      () => refreshUndoClock((value) => value + 1),
      Math.max(0, state.undo.expiresAt - Date.now()) + 30,
    )
    return () => window.clearTimeout(timer)
  }, [state?.undo])

  useEffect(() => {
    const timer = setInterval(() => refreshUndoClock((value) => value + 1), 5000)
    return () => clearInterval(timer)
  }, [])

  if (!state) return <LoadingRoom code={session.roomCode} connection={connection} />
  const me = state.players.find((player) => player.id === session.playerId)
  if (!me) return <LoadingRoom code={session.roomCode} connection="reconnecting" />
  const isDealer = state.hand?.dealerPlayerId === me.id
  const canControlDeal = me.isHost || isDealer
  const actions = legalActions(state, me.id)
  const sendBet = (command: GameCommand) => {
    if (command.type === 'all-in' || (command.type === 'call' && actions?.toCall === me.stack))
      chips.prepare()
    return send(command)
  }
  const betweenHands = state.phase === 'waiting' || state.phase === 'hand-complete'
  const pendingRebuys = state.players.filter((player) => player.pendingRebuy > 0)
  const canUndo = state.undo?.playerId === me.id && state.undo.expiresAt > Date.now()

  const dealerTask = canControlDeal
    ? state.phase === 'preparing'
      ? {
          label: 'Cards dealt',
          command: { type: 'cards-dealt' } as GameCommand,
          hint: `Deal to ${state.hand?.participantIds.length ?? 0} active players`,
        }
      : state.phase.startsWith('await-')
        ? {
            label: `${state.phase.replace('await-', '')} dealt`,
            command: { type: 'street-dealt' } as GameCommand,
            hint:
              state.phase === 'await-flop'
                ? 'Deal 3 flop cards, then continue'
                : `Deal 1 ${state.phase.replace('await-', '')} card, then continue`,
          }
        : state.phase === 'runout'
          ? {
              label: 'Choose winners',
              command: { type: 'runout-complete' } as GameCommand,
              hint: 'Deal the rest of the physical board first',
            }
          : null
    : null

  const readiness = nextHandStatus(state, me.id)
  const canStartHand = readiness.canStart

  return (
    <main className="room-shell">
      <header className="room-header">
        <Brand compact />
        <div className="room-header__center">
          <span className="stakes">
            <small>Blinds</small>
            {formatChips(state.settings.smallBlind)} / {formatChips(state.settings.bigBlind)}
          </span>
          <button className="room-code" onClick={() => setSheet('share')}>
            <small>Room</small>
            <span>{state.code}</span>
            <Share2 size={14} />
          </button>
        </div>
        <div className="room-header__right">
          <ConnectionBadge state={connection} />
          <button className="icon-button" onClick={() => setSheet('menu')} aria-label="Table menu">
            <Menu size={21} />
          </button>
        </div>
      </header>

      <div className="table-toolbar">
        <div>
          <h1>Your private table</h1>
          <span>
            {state.players.filter((player) => player.seat !== null).length} / {state.settings.maxSeats} seated
            {state.hand ? ` · Hand ${state.hand.number}` : ''}
          </span>
        </div>
        {canUndo ? (
          <button disabled={pending} onClick={() => send({ type: 'undo-last-action' })}>
            <RefreshCw size={16} /> Undo last action
          </button>
        ) : (
          <button onClick={() => setSheet('share')}>
            <UserRoundPlus size={18} /> Invite friends
          </button>
        )}
      </div>
      <div className="sr-only" role="status" aria-live="polite">
        {turnAlert.yourTurn ? 'Your turn. Choose your action.' : notice}
      </div>
      <AnimatePresence>
        {error && (
          <motion.button
            className="toast"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            onClick={clearError}
          >
            <span role="alert">{error}</span>
            <X size={17} />
          </motion.button>
        )}
      </AnimatePresence>

      {pendingRebuys.length > 0 && me.isHost && (
        <div className="host-alert">
          <CircleDollarSign size={18} />
          <span>
            <strong>{pendingRebuys[0].name}</strong> requests {formatChips(pendingRebuys[0].pendingRebuy)}{' '}
            chips
          </span>
          <button
            disabled={pending}
            onClick={() => send({ type: 'approve-rebuy', playerId: pendingRebuys[0].id })}
          >
            Approve
          </button>
          <button
            disabled={pending}
            onClick={() => send({ type: 'reject-rebuy', playerId: pendingRebuys[0].id })}
          >
            Decline
          </button>
        </div>
      )}

      <div className="table-scroll">
        <PokerTable shove={chips.shove} state={state} me={me} send={send} pending={pending} />
      </div>

      <section className="control-dock">
        {reviewPhase ? (
          <div className="waiting-control">
            <Flag size={18} />
            <span>{state.phase === 'closed' ? 'Session closed' : 'Review your final result'}</span>
            <button onClick={() => setSheet('results')}>Results</button>
          </div>
        ) : awaitingAck ? (
          <div className="waiting-control" role="status">
            <LoaderCircle className="spin" size={20} />
            <span>
              {connection === 'connected'
                ? 'Confirming your action…'
                : 'Reconnecting to confirm your last action…'}
            </span>
          </div>
        ) : connection !== 'connected' ? (
          <div className="waiting-control">
            <LoaderCircle className="spin" size={20} />
            <span>{connection === 'offline' ? 'You’re offline' : 'Reconnecting to the table…'}</span>
          </div>
        ) : me.seat === null ? (
          <div className="waiting-control">
            <UserRoundPlus size={21} />
            <span>Choose an open seat on the table</span>
          </div>
        ) : state.phase === 'paused' ? (
          <div className="waiting-control">
            <Pause size={20} />
            <span>Table paused by the host</span>
            {me.isHost && <button onClick={() => send({ type: 'resume' })}>Resume</button>}
          </div>
        ) : dealerTask ? (
          <DealerTask task={dealerTask} pending={pending} onConfirm={() => send(dealerTask.command)} />
        ) : state.phase === 'showdown' && canControlDeal ? (
          <DealerTask
            task={{
              label: 'Choose winners',
              hint: `${state.hand?.pots.length ?? 1} pot${(state.hand?.pots.length ?? 1) === 1 ? '' : 's'} to award`,
            }}
            pending={pending}
            onConfirm={() => setSheet('showdown')}
          />
        ) : actions ? (
          <ActionDock
            state={state}
            actions={actions}
            pending={pending}
            send={sendBet}
            openRaise={() => setSheet('raise')}
          />
        ) : betweenHands && !canStartHand ? (
          <div className="waiting-control">
            <span>{readiness.reason}</span>
            {readiness.canReturn && (
              <button disabled={pending} onClick={() => send({ type: 'return-next' })}>
                Return to play
              </button>
            )}
            {!readiness.canReturn && readiness.needsChips && (
              <button disabled={pending} onClick={() => setSheet('rebuy')}>
                Add chips
              </button>
            )}
          </div>
        ) : canStartHand ? (
          <div className="next-hand-control">
            <div className="result-summary">
              <span>
                <Check size={13} /> {state.phase === 'waiting' ? 'Everyone ready?' : 'Hand complete'}
              </span>
              <p>{state.hand?.resultSummary ?? 'Deal your first hand when everyone is seated.'}</p>
            </div>
            <button disabled={pending} onClick={() => send({ type: 'new-hand' })}>
              <Play size={19} fill="currentColor" />{' '}
              {state.phase === 'waiting' ? 'Start first hand' : 'New hand'}
            </button>
          </div>
        ) : (
          <WaitingState state={state} me={me} />
        )}
      </section>

      <nav className="room-footer">
        <button onClick={() => setSheet('ledger')}>
          <Clock3 size={18} />
          <span>History</span>
        </button>
        <button disabled={me.seat === null || reviewPhase} onClick={() => setSheet('rebuy')}>
          <Plus size={18} />
          <span>Add chips</span>
        </button>
        <span className="footer-stack">
          <small>{state.phase === 'closed' ? 'Your net result' : 'Your stack'}</small>
          <strong>{formatChips(state.phase === 'closed' ? me.cashOut - me.buyIn : me.stack)}</strong>
        </span>
      </nav>

      <AnimatePresence>
        {sheet === 'share' && <ShareSheet state={state} onClose={() => setSheet(null)} />}
        {sheet === 'ledger' && <LedgerSheet state={state} onClose={() => setSheet(null)} />}
        {sheet === 'menu' && (
          <MenuSheet
            state={state}
            me={me}
            pending={pending}
            send={send}
            soundEnabled={turnAlert.enabled}
            toggleSound={turnAlert.toggle}
            chipSound={chips.enabled}
            toggleChips={chips.toggle}
            openManage={() => setSheet('manage')}
            openResults={() => setSheet('results')}
            onClose={() => setSheet(null)}
            onExit={onExit}
          />
        )}
        {sheet === 'raise' && actions && (
          <RaiseSheet
            state={state}
            me={me}
            actions={actions}
            pending={pending}
            send={sendBet}
            onClose={() => setSheet(null)}
          />
        )}
        {sheet === 'showdown' && (
          <ShowdownSheet state={state} pending={pending} send={send} onClose={() => setSheet(null)} />
        )}
        {sheet === 'manage' && (
          <Sheet
            title="Seats & host controls"
            subtitle="Match the real table. Keep changes transparent."
            onClose={() => setSheet(null)}
          >
            <ManagePanel state={state} me={me} pending={pending} send={send} />
          </Sheet>
        )}
        {sheet === 'results' && (
          <Sheet
            title={state.phase === 'closed' ? 'Final results' : 'Review the night'}
            subtitle={`Room ${state.code} · ${state.hand?.number ?? 0} hand${state.hand?.number === 1 ? '' : 's'}`}
            onClose={() => setSheet(null)}
          >
            <ResultsPanel state={state} me={me} pending={pending} send={send} />
          </Sheet>
        )}
        {sheet === 'rebuy' && (
          <RebuySheet state={state} me={me} pending={pending} send={send} onClose={() => setSheet(null)} />
        )}
      </AnimatePresence>
    </main>
  )
}

function LoadingRoom({ code, connection }: { code: string; connection: ConnectionState }) {
  return (
    <main className="loading-room">
      <Brand />
      <LoaderCircle className="spin" size={28} />
      <h1>Opening room {code}</h1>
      <p>{connection === 'reconnecting' ? 'Restoring your seat…' : 'Connecting securely…'}</p>
    </main>
  )
}

function ConnectionBadge({ state }: { state: ConnectionState }) {
  return (
    <span className={`connection connection--${state}`} title={state}>
      {state === 'connected' ? (
        <i className="presence presence--online" />
      ) : state === 'offline' ? (
        <WifiOff size={15} />
      ) : (
        <RefreshCw className="spin" size={15} />
      )}
      <span>{state === 'connected' ? 'Connected' : state}</span>
    </span>
  )
}
