import {
  ArrowLeft,
  ChevronRight,
  Clock3,
  Flag,
  LogOut,
  Pause,
  Play,
  UsersRound,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { tableIsBetweenHands } from '../../engine/table'
import { formatChips } from '../../shared/format'
import type { GameCommand } from '../../shared/protocol'
import type { Player, RoomState } from '../../shared/types'
import { Sheet } from '../components/Sheet'
import type { Send } from '../room/use-room-connection'

export function MenuSheet({
  state,
  me,
  pending,
  send,
  onClose,
  onExit,
  soundEnabled,
  toggleSound,
  chipSound,
  toggleChips,
  openManage,
  openResults,
}: {
  state: RoomState
  me: Player
  pending: boolean
  send: Send
  onClose: () => void
  onExit: () => void
  soundEnabled: boolean
  toggleSound: () => void
  chipSound: boolean
  toggleChips: () => void
  openManage: () => void
  openResults: () => void
}) {
  const betweenHands = tableIsBetweenHands(state)
  const doCommand = (command: GameCommand) => {
    if (send(command)) onClose()
  }
  return (
    <Sheet
      title="Table menu"
      subtitle={`${me.name} · Seat ${me.seat === null ? 'not selected' : me.seat + 1}`}
      onClose={onClose}
    >
      <p className="sheet-note">
        Rooms are saved for 30 days after activity. Reconnecting preserves your seat and chips.{' '}
        {state.expiresAt && <>Current expiry: {new Date(state.expiresAt).toLocaleDateString()}. </>}Download
        the ledger to keep a permanent copy.
      </p>
      <div className="menu-list">
        {me.isHost && state.phase !== 'closed' && (
          <button
            disabled={pending}
            onClick={() => doCommand({ type: 'set-room-lock', locked: !state.joinsLocked })}
          >
            <span className="menu-icon">
              <UsersRound size={19} />
            </span>
            <div>
              <strong>{state.joinsLocked ? 'Reopen joining' : 'Lock joining'}</strong>
              <small>
                {state.joinsLocked
                  ? 'Table is locked. Existing players can still reconnect.'
                  : 'Anyone with the code can join. Locks automatically at the first hand.'}
              </small>
            </div>
          </button>
        )}
        <button onClick={toggleChips} aria-pressed={chipSound}>
          <span className="menu-icon">{chipSound ? <Volume2 size={19} /> : <VolumeX size={19} />}</span>
          <div>
            <strong>Chip sound: {chipSound ? 'on' : 'off'}</strong>
            <small>Play the chips on this device when you go all-in.</small>
          </div>
        </button>
        <button onClick={toggleSound} aria-pressed={soundEnabled}>
          <span className="menu-icon">{soundEnabled ? <Volume2 size={19} /> : <VolumeX size={19} />}</span>
          <div>
            <strong>Turn alerts: {soundEnabled ? 'on' : 'off'}</strong>
            <small>A soft sound while this app is open; vibration where supported.</small>
          </div>
        </button>
        {state.phase !== 'closed' && (
          <button onClick={openManage}>
            <span className="menu-icon">
              <UsersRound size={19} />
            </span>
            <div>
              <strong>Seats & host controls</strong>
              <small>Change seats, transfer hosting, or review a correction.</small>
            </div>
            <ChevronRight size={18} />
          </button>
        )}
        <button onClick={openResults}>
          <span className="menu-icon">
            <Flag size={19} />
          </span>
          <div>
            <strong>{state.phase === 'closed' ? 'Final results' : 'End-of-night results'}</strong>
            <small>Review buy-ins, cash-outs, and the session summary.</small>
          </div>
          <ChevronRight size={18} />
        </button>
        {me.seat !== null && !['closed', 'reviewing'].includes(state.phase) && (
          <button
            disabled={pending}
            onClick={() =>
              doCommand(me.sittingOut || me.sitOutNext ? { type: 'return-next' } : { type: 'sit-out-next' })
            }
          >
            <span className="menu-icon">
              <Clock3 size={19} />
            </span>
            <div>
              <strong>{me.sittingOut || me.sitOutNext ? 'Return next hand' : 'Sit out next hand'}</strong>
              <small>Your stack stays safe.</small>
            </div>
            <ChevronRight size={18} />
          </button>
        )}
        {me.isHost && !['closed', 'reviewing'].includes(state.phase) && (
          <button
            disabled={pending}
            onClick={() => doCommand(state.phase === 'paused' ? { type: 'resume' } : { type: 'pause' })}
          >
            <span className="menu-icon">
              {state.phase === 'paused' ? <Play size={19} /> : <Pause size={19} />}
            </span>
            <div>
              <strong>{state.phase === 'paused' ? 'Resume table' : 'Pause table'}</strong>
              <small>Stops all player actions.</small>
            </div>
            <ChevronRight size={18} />
          </button>
        )}
        {me.seat !== null && (
          <button disabled={!betweenHands || pending} onClick={() => doCommand({ type: 'leave-seat' })}>
            <span className="menu-icon">
              <LogOut size={19} />
            </span>
            <div>
              <strong>Cash out & leave seat</strong>
              <small>
                {betweenHands
                  ? `Record ${formatChips(me.stack)} as your cash-out.`
                  : 'Available after this hand.'}
              </small>
            </div>
            <ChevronRight size={18} />
          </button>
        )}
        <button
          onClick={() => {
            onClose()
            onExit()
          }}
        >
          <span className="menu-icon">
            <ArrowLeft size={19} />
          </span>
          <div>
            <strong>Leave this screen</strong>
            <small>Your seat remains reserved.</small>
          </div>
          <ChevronRight size={18} />
        </button>
      </div>
    </Sheet>
  )
}
