import { useEffect, useState } from 'react'
import {
  CircleDollarSign,
  Clock3,
  LoaderCircle,
  Menu,
  Plus,
  RefreshCw,
  Share2,
  UserRoundPlus,
  WifiOff,
  X,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { legalActions } from '../../engine/hand'
import { formatChips } from '../../shared/format'
import type { RoomPhase, RoomSession } from '../../shared/types'
import { Brand } from '../components/Brand'
import { Sheet } from '../components/Sheet'
import { ControlDock } from './ControlDock'
import { PokerTable } from './PokerTable'
import { useAllIn } from './use-all-in'
import { useRoomConnection, type ConnectionState, type Send } from './use-room-connection'
import { useTurnAlert } from './use-turn-alert'
import { useWakeLock } from './use-wake-lock'
import { LedgerSheet } from '../sheets/LedgerSheet'
import { ManagePanel } from '../sheets/ManagePanel'
import { MenuSheet } from '../sheets/MenuSheet'
import { RaiseSheet } from '../sheets/RaiseSheet'
import { RebuySheet } from '../sheets/RebuySheet'
import { ResultsPanel } from '../sheets/ResultsPanel'
import { ShareSheet } from '../sheets/ShareSheet'
import { ShowdownSheet } from '../sheets/ShowdownSheet'

type SheetName = 'share' | 'ledger' | 'menu' | 'raise' | 'showdown' | 'rebuy' | 'manage' | 'results'

const isOver = (phase?: RoomPhase) => phase === 'reviewing' || phase === 'closed'

export function LiveRoom({
  session,
  onInvalidSession,
  onExit,
}: {
  session: RoomSession
  onInvalidSession: () => void
  onExit: () => void
}) {
  const {
    state,
    connection,
    pending: awaitingAck,
    notice,
    error,
    clearError,
    send,
  } = useRoomConnection(session, onInvalidSession)
  const pending = awaitingAck || connection !== 'connected'
  const turnAlert = useTurnAlert(state, session.playerId)
  const chips = useAllIn(state, connection === 'connected', session.playerId)
  const undoIsOpen = useUndoWindow(state?.undo?.expiresAt)
  const [sheet, setSheet] = useState<SheetName | null>(null)
  useWakeLock()

  useEffect(() => {
    if (isOver(state?.phase)) setSheet('results')
  }, [state?.phase])

  if (!state) return <LoadingRoom code={session.roomCode} connection={connection} />
  const me = state.players.find((player) => player.id === session.playerId)
  if (!me) return <LoadingRoom code={session.roomCode} connection="reconnecting" />
  const actions = legalActions(state, me.id)
  const sendBet: Send = (command) => {
    if (command.type === 'all-in' || (command.type === 'call' && actions?.toCall === me.stack))
      chips.prepare()
    return send(command)
  }
  const rebuy = me.isHost && state.players.find((player) => player.pendingRebuy > 0)
  const canUndo = undoIsOpen && state.undo?.playerId === me.id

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

      {rebuy && (
        <div className="host-alert">
          <CircleDollarSign size={18} />
          <span>
            <strong>{rebuy.name}</strong> requests {formatChips(rebuy.pendingRebuy)} chips
          </span>
          <button
            className="primary-button"
            disabled={pending}
            onClick={() => send({ type: 'approve-rebuy', playerId: rebuy.id })}
          >
            Approve
          </button>
          <button
            className="secondary-button"
            disabled={pending}
            onClick={() => send({ type: 'reject-rebuy', playerId: rebuy.id })}
          >
            Decline
          </button>
        </div>
      )}

      <div className="table-scroll">
        <PokerTable shove={chips.shove} state={state} me={me} send={send} pending={pending} />
      </div>

      <section className="control-dock">
        <ControlDock
          state={state}
          me={me}
          actions={actions}
          connection={connection}
          awaitingAck={awaitingAck}
          send={sendBet}
          openSheet={setSheet}
        />
      </section>

      <nav className="room-footer">
        <button onClick={() => setSheet('ledger')}>
          <Clock3 size={18} />
          <span>History</span>
        </button>
        <button disabled={me.seat === null || isOver(state.phase)} onClick={() => setSheet('rebuy')}>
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

/** True until the time to undo a bet runs out. */
function useUndoWindow(expiresAt = 0) {
  const [expired, setExpired] = useState(0)
  useEffect(() => {
    if (!expiresAt) return
    const timer = setTimeout(() => setExpired(expiresAt), expiresAt - Date.now())
    return () => clearTimeout(timer)
  }, [expiresAt])
  return expiresAt !== expired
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
      {state === 'connected' && <i className="presence presence--online" />}
      {state === 'offline' && <WifiOff size={15} />}
      {(state === 'connecting' || state === 'reconnecting') && <RefreshCw className="spin" size={15} />}
      <span>{state === 'connected' ? 'Connected' : state}</span>
    </span>
  )
}
