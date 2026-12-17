import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  Users,
  Layers,
  Check,
  ChevronRight,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  Copy,
  Link as LinkIcon,
  LoaderCircle,
  LogOut,
  Menu,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Share2,
  ShieldCheck,
  UserRoundPlus,
  Wifi,
  WifiOff,
  Volume2,
  VolumeX,
  Flag,
  UsersRound,
  X,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import QRCode from 'qrcode'
import { formatChips, legalActions, roomChipBalance, nextHandStatus } from '../engine/game'
import { getBetPresets } from './bet-sizing'
import type {
  GameCommand,
  HandAction,
  Player,
  RoomPhase,
  RoomSession,
  RoomState,
  ServerMessage,
  SessionResponse,
} from '../shared/types'

import { useRoomConnection, type ConnectionState } from './use-room-connection'
import { ManagePanel, ResultsPanel } from './session-panels'
import { AllInPush } from './AllInPush'
import { useAllIn } from './use-all-in'
import { useTurnAlert } from './use-turn-alert'

const sessionKey = (code: string) => `poker-offline:session:${code}`

const loadSession = (code: string): RoomSession | null => {
  try {
    const raw = localStorage.getItem(sessionKey(code))
    return raw ? JSON.parse(raw) as RoomSession : null
  } catch {
    return null
  }
}

const saveSession = ({ roomCode, playerId, token }: RoomSession) => {
  const session = { roomCode, playerId, token }
  localStorage.setItem(sessionKey(session.roomCode), JSON.stringify(session))
  localStorage.setItem('poker-offline:last-room', session.roomCode)
}

const roomFromPath = () => location.pathname.match(/^\/room\/([A-Z0-9]{6})\/?$/)?.[1] ?? null

const navigate = (path: string) => {
  history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  })
  const data = await response.json() as T & { error?: string }
  if (!response.ok) throw new Error(data.error ?? 'Something went wrong.')
  return data
}

function App() {
  const [roomCode, setRoomCode] = useState(roomFromPath)

  useEffect(() => {
    const onLocation = () => setRoomCode(roomFromPath())
    window.addEventListener('popstate', onLocation)
    return () => window.removeEventListener('popstate', onLocation)
  }, [])

  return roomCode
    ? <RoomPage code={roomCode} onExit={() => navigate('/')} />
    : <HomePage />
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <button className={`brand ${compact ? 'brand--compact' : ''}`} onClick={() => navigate('/')} aria-label="Poker Offline home">
      <span className="brand__mark">
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path d="M16 3.5C13.6 7.8 5.7 12.1 5.7 18.4c0 3.8 2.7 6.7 6.2 6.7 1.9 0 3.4-.9 4.1-2.5-.2 3.1-1.3 5.4-3.7 7.4h7.4c-2.4-2-3.5-4.3-3.7-7.4.7 1.6 2.2 2.5 4.1 2.5 3.5 0 6.2-2.9 6.2-6.7C26.3 12.1 18.4 7.8 16 3.5Z" />
          <path className="brand__stem" d="M16 18.5v8" />
        </svg>
      </span>
      <span>
        <strong>Poker Offline</strong>
        {!compact && <small>Physical cards · Virtual chips</small>}
      </span>
    </button>
  )
}

function HomePage() {
  const [mode, setMode] = useState<'create' | 'join'>('create')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [hostName, setHostName] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(() => !window.matchMedia('(max-width: 700px)').matches)
  const [defaults] = useState(() => { try { return JSON.parse(localStorage.getItem('poker-offline:settings') ?? 'null') as { smallBlind: number; bigBlind: number; buyIn: number } | null } catch { return null } })
  const [recent] = useState(() => { try { const code = localStorage.getItem('poker-offline:last-room'); return code && loadSession(code) ? code : null } catch { return null } })
  const [smallBlind, setSmallBlind] = useState(defaults?.smallBlind ?? 5)
  const [bigBlind, setBigBlind] = useState(defaults?.bigBlind ?? 10)
  const [buyIn, setBuyIn] = useState(defaults?.buyIn ?? 1000)
  const [joinName, setJoinName] = useState('')
  const [joinCode, setJoinCode] = useState('')

  const createRoom = async (event: FormEvent) => {
    event.preventDefault()
    if (!hostName.trim()) return setError('Enter your nickname.')
    if (!Number.isSafeInteger(smallBlind) || !Number.isSafeInteger(bigBlind) || smallBlind <= 0 || bigBlind < smallBlind) return setError('Big blind must be at least the small blind.')
    if (!Number.isSafeInteger(buyIn) || buyIn < bigBlind * 10) return setError('Starting stack must be at least 10 big blinds.')
    setLoading(true)
    setError('')
    try {
      const result = await api<SessionResponse>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({ hostName, smallBlind, bigBlind, defaultBuyIn: buyIn }),
      })
      saveSession(result)
      localStorage.setItem('poker-offline:settings', JSON.stringify({ smallBlind, bigBlind, buyIn }))
      navigate(`/room/${result.roomCode}`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create the room.')
    } finally {
      setLoading(false)
    }
  }

  const joinRoom = async (event: FormEvent) => {
    event.preventDefault()
    const code = joinCode.replace(/[^a-z0-9]/gi, '').toUpperCase()
    if (code.length !== 6 || !joinName.trim()) {
      setError('Enter your nickname and the 6-character room code.')
      return
    }
    setLoading(true); setError('')
    try {
      const existing = loadSession(code)
      const result = existing ?? await api<SessionResponse>(`/api/rooms/${code}/join`, { method: 'POST', body: JSON.stringify({ name: joinName.trim() }) })
      saveSession(result)
      navigate(`/room/${code}`)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not join the room.') }
    finally { setLoading(false) }
  }

  return (
    <main className="home-shell">
      <nav className="home-nav"><Brand />{recent && <button className="recent-room" onClick={() => navigate(`/room/${recent}`)}>Return to {recent} <ChevronRight size={16} /></button>}</nav>
      <section className="hero">
        <div className="hero__copy">
          <h1>Good friends.<br />Real cards.<br /><em>Great poker.</em></h1>
          <p>Keep the cards on the table.<br />We’ll take care of the chips.</p>
          <ol className="how-it-works">
            <li><span>1</span><Users size={22} /><strong>Create a table</strong></li>
            <li><span>2</span><Share2 size={22} /><strong>Invite your friends</strong></li>
            <li><span>3</span><Layers size={22} /><strong>Deal and play</strong></li>
          </ol>
        </div>

        <motion.section className="setup-card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
          <h2 className="setup-title">Your table. Your rules.</h2>
          <div className="segmented" aria-label="Room action">
            <button aria-pressed={mode === 'create'} className={mode === 'create' ? 'active' : ''} onClick={() => { setMode('create'); setError('') }}>Create a table</button>
            <button aria-pressed={mode === 'join'} className={mode === 'join' ? 'active' : ''} onClick={() => { setMode('join'); setError('') }}>Join a table</button>
          </div>

          {mode === 'create' ? (
            <form onSubmit={createRoom} onInvalidCapture={() => setSettingsOpen(true)} className="setup-form">
              <Field label="Your nickname">
                <input required autoComplete="nickname" enterKeyHint="go" value={hostName} onChange={(event) => setHostName(event.target.value)} placeholder="e.g. Ace" maxLength={20} />
              </Field>
              <details className="setup-settings" open={settingsOpen} onToggle={(event) => setSettingsOpen(event.currentTarget.open)}>
                <summary><span><strong>Table settings</strong><small>Blinds {formatChips(smallBlind)} / {formatChips(bigBlind)} · Stack {formatChips(buyIn)}</small></span><ChevronDown size={20} /></summary>
                <div className="setup-settings__fields">
              <div className="field-row">
                <Field label="Small blind"><NumberInput value={smallBlind} onChange={setSmallBlind} /></Field>
                <Field label="Big blind"><NumberInput value={bigBlind} onChange={setBigBlind} /></Field>
              </div>
              <Field label="Starting stack">
                <NumberInput value={buyIn} onChange={setBuyIn} large />
                <span className="field-hint">Virtual chips for each player.</span>
              </Field>
              </div></details>
              <div className="stack-summary"><Layers size={19} /><span>{bigBlind > 0 ? `${Math.floor(buyIn / bigBlind)} big blinds per player` : 'Set your blinds to get started'}</span></div>
              {error && <InlineError>{error}</InlineError>}
              <PrimaryButton loading={loading}>Create private table <ChevronRight size={19} /></PrimaryButton>
              <p className="form-footnote">No download. No signup. Internet required.</p>
            </form>
          ) : (
            <form onSubmit={joinRoom} className="setup-form">
              <Field label="Your nickname">
                <input required autoComplete="nickname" value={joinName} onChange={(event) => setJoinName(event.target.value)} placeholder="e.g. Maya" maxLength={20} />
              </Field>
              <Field label="Room code">
                <input required className="room-code-input" autoCapitalize="characters" value={joinCode} onChange={(event) => setJoinCode(event.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6))} autoComplete="off" enterKeyHint="go" spellCheck={false} placeholder="A7K9Q2" minLength={6} maxLength={6} />
              </Field>
              {error && <InlineError>{error}</InlineError>}
              <PrimaryButton loading={loading}>Join the table <ChevronRight size={19} /></PrimaryButton>
            </form>
          )}
        </motion.section>
      </section>
      <footer className="home-footer">Physical cards. Virtual chips. All together.</footer>
    </main>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

function NumberInput({ value, onChange, large = false }: { value: number; onChange: (value: number) => void; large?: boolean }) {
  return <input className={large ? 'number-input number-input--large' : 'number-input'} type="number" inputMode="numeric" min={1} step={1} value={value || ''} onChange={(event) => onChange(Number(event.target.value) || 0)} />
}

function PrimaryButton({ children, loading = false }: { children: ReactNode; loading?: boolean }) {
  return <button className="primary-button" disabled={loading}>{loading ? <LoaderCircle className="spin" size={20} /> : children}</button>
}

function InlineError({ children }: { children: ReactNode }) {
  return <div className="inline-error" role="alert">{children}</div>
}

function RoomPage({ code, onExit }: { code: string; onExit: () => void }) {
  const [session, setSession] = useState<RoomSession | null>(() => loadSession(code))
  const [joinName, setJoinName] = useState(() => sessionStorage.getItem(`poker-offline:join-name:${code}`) ?? '')
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')

  const join = async (event: FormEvent) => {
    event.preventDefault()
    setJoining(true)
    setError('')
    try {
      const result = await api<SessionResponse>(`/api/rooms/${code}/join`, { method: 'POST', body: JSON.stringify({ name: joinName }) })
      saveSession(result)
      sessionStorage.removeItem(`poker-offline:join-name:${code}`)
      setSession(result)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not join the room.')
    } finally {
      setJoining(false)
    }
  }

  if (!session) {
    return (
      <main className="join-shell">
        <button className="back-button" onClick={onExit}><ArrowLeft size={18} /> Home</button>
        <section className="join-card">
          <Brand />
          <div className="room-pill">Room {code}</div>
          <h1>Pull up a seat</h1>
          <p>Choose a nickname. No account needed.</p>
          <form onSubmit={join} className="setup-form">
            <Field label="Your nickname"><input required autoComplete="nickname" enterKeyHint="go" value={joinName} onChange={(event) => setJoinName(event.target.value)} placeholder="e.g. Maya" maxLength={20} /></Field>
            {error && <InlineError>{error}</InlineError>}
            <PrimaryButton loading={joining}>Enter room <ChevronRight size={19} /></PrimaryButton>
          </form>
        </section>
      </main>
    )
  }

  return <LiveRoom session={session} onInvalidSession={() => { localStorage.removeItem(sessionKey(code)); setSession(null) }} onExit={onExit} />
}


function LiveRoom({ session, onInvalidSession, onExit }: { session: RoomSession; onInvalidSession: () => void; onExit: () => void }) {
  const stableInvalid = useCallback(onInvalidSession, [onInvalidSession])
  const { state, connection, pending: awaitingAck, notice, error, clearError, send } = useRoomConnection(session, stableInvalid)
  const pending = awaitingAck || connection !== 'connected'
  const turnAlert = useTurnAlert(state, session.playerId)
  const chips = useAllIn(state, connection === 'connected', session.playerId)
  const [sheet, setSheet] = useState<'share' | 'ledger' | 'menu' | 'raise' | 'showdown' | 'rebuy' | 'manage' | 'results' | null>(null)
  const reviewPhase = state?.phase === 'reviewing' || state?.phase === 'closed'
  useEffect(() => { if (state?.phase === 'reviewing' || state?.phase === 'closed') setSheet('results') }, [state?.phase])
  const [, refreshUndoClock] = useState(0)

  useEffect(() => {
    if (!('wakeLock' in navigator)) return
    let disposed = false
    let lock: { release: () => Promise<void> } | null = null
    const request = async () => {
      if (document.visibilityState !== 'visible') return
      try { const next = await (navigator as Navigator & { wakeLock: { request: () => Promise<{ release: () => Promise<void> }> } }).wakeLock.request(); if (disposed) await next.release(); else lock = next } catch { /* optional */ }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => { disposed = true; document.removeEventListener('visibilitychange', request); void lock?.release() }
  }, [])

  useEffect(() => {
    if (!state?.undo) return
    const timer = window.setTimeout(() => refreshUndoClock((value) => value + 1), Math.max(0, state.undo.expiresAt - Date.now()) + 30)
    return () => window.clearTimeout(timer)
  }, [state?.undo])

  useEffect(() => { const timer = setInterval(() => refreshUndoClock(value => value + 1), 5000); return () => clearInterval(timer) }, [])

  if (!state) return <LoadingRoom code={session.roomCode} connection={connection} />
  const me = state.players.find((player) => player.id === session.playerId)
  if (!me) return <LoadingRoom code={session.roomCode} connection="reconnecting" />
  const isDealer = state.hand?.dealerPlayerId === me.id
  const canControlDeal = me.isHost || isDealer
  const actions = legalActions(state, me.id)
  const sendBet = (command: GameCommand) => {
    if (command.type === 'all-in' || (command.type === 'call' && actions?.toCall === me.stack)) chips.prepare()
    return send(command)
  }
  const betweenHands = state.phase === 'waiting' || state.phase === 'hand-complete'
  const pendingRebuys = state.players.filter((player) => player.pendingRebuy > 0)
  const canUndo = state.undo?.playerId === me.id && state.undo.expiresAt > Date.now()

  const dealerTask = canControlDeal
    ? state.phase === 'preparing' ? { label: 'Cards dealt', command: { type: 'cards-dealt' } as GameCommand, hint: `Deal to ${state.hand?.participantIds.length ?? 0} active players` }
      : state.phase.startsWith('await-') ? { label: `${state.phase.replace('await-', '')} dealt`, command: { type: 'street-dealt' } as GameCommand, hint: state.phase === 'await-flop' ? 'Deal 3 flop cards, then continue' : `Deal 1 ${state.phase.replace('await-', '')} card, then continue` }
        : state.phase === 'runout' ? { label: 'Choose winners', command: { type: 'runout-complete' } as GameCommand, hint: 'Deal the rest of the physical board first' }
          : null
    : null

  const readiness = nextHandStatus(state, me.id)
  const canStartHand = readiness.canStart

  return (
    <main className="room-shell">
      <header className="room-header">
        <Brand compact />
        <div className="room-header__center">
          <span className="stakes"><small>Blinds</small>{formatChips(state.settings.smallBlind)} / {formatChips(state.settings.bigBlind)}</span>
          <button className="room-code" onClick={() => setSheet('share')}><small>Room</small><span>{state.code}</span><Share2 size={14} /></button>
        </div>
        <div className="room-header__right">
          <ConnectionBadge state={connection} />
          <button className="icon-button" onClick={() => setSheet('menu')} aria-label="Table menu"><Menu size={21} /></button>
        </div>
      </header>

      <div className="table-toolbar"><div><h1>Your private table</h1><span>{state.players.filter((player) => player.seat !== null).length} / {state.settings.maxSeats} seated{state.hand ? ` · Hand ${state.hand.number}` : ''}</span></div>
        {canUndo
          ? <button disabled={pending} onClick={() => send({ type: 'undo-last-action' })}><RefreshCw size={16} /> Undo last action</button>
          : <button onClick={() => setSheet('share')}><UserRoundPlus size={18} /> Invite friends</button>}
      </div>
      <div className="sr-only" role="status" aria-live="polite">{turnAlert.yourTurn ? 'Your turn. Choose your action.' : notice}</div>
      <AnimatePresence>{error && <motion.button className="toast" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} onClick={clearError}><span role="alert">{error}</span><X size={17} /></motion.button>}</AnimatePresence>

      {pendingRebuys.length > 0 && me.isHost && (
        <div className="host-alert">
          <CircleDollarSign size={18} />
          <span><strong>{pendingRebuys[0].name}</strong> requests {formatChips(pendingRebuys[0].pendingRebuy)} chips</span>
          <button disabled={pending} onClick={() => send({ type: 'approve-rebuy', playerId: pendingRebuys[0].id })}>Approve</button>
          <button disabled={pending} onClick={() => send({ type: 'reject-rebuy', playerId: pendingRebuys[0].id })}>Decline</button>
        </div>
      )}

      <div className="table-scroll"><PokerTable shove={chips.shove} state={state} me={me} send={send} pending={pending} /></div>

      <section className="control-dock">
        {reviewPhase ? (
          <div className="waiting-control"><Flag size={18} /><span>{state.phase === 'closed' ? 'Session closed' : 'Review your final result'}</span><button onClick={() => setSheet('results')}>Results</button></div>
        ) : awaitingAck ? (
          <div className="waiting-control" role="status"><LoaderCircle className="spin" size={20} /><span>{connection === 'connected' ? 'Confirming your action…' : 'Reconnecting to confirm your last action…'}</span></div>
        ) : connection !== 'connected' ? (
          <div className="waiting-control"><LoaderCircle className="spin" size={20} /><span>{connection === 'offline' ? 'You’re offline' : 'Reconnecting to the table…'}</span></div>
        ) : me.seat === null ? (
          <div className="waiting-control"><UserRoundPlus size={21} /><span>Choose an open seat on the table</span></div>
        ) : state.phase === 'paused' ? (
          <div className="waiting-control"><Pause size={20} /><span>Table paused by the host</span>{me.isHost && <button onClick={() => send({ type: 'resume' })}>Resume</button>}</div>
        ) : dealerTask ? (
          <DealerTask task={dealerTask} pending={pending} onConfirm={() => send(dealerTask.command)} />
        ) : state.phase === 'showdown' && canControlDeal ? (
          <DealerTask task={{ label: 'Choose winners', hint: `${state.hand?.pots.length ?? 1} pot${(state.hand?.pots.length ?? 1) === 1 ? '' : 's'} to award` }} pending={pending} onConfirm={() => setSheet('showdown')} />
        ) : actions ? (
          <ActionDock state={state} actions={actions} pending={pending} send={sendBet} openRaise={() => setSheet('raise')} />
        ) : betweenHands && !canStartHand ? (
          <div className="waiting-control"><span>{readiness.reason}</span>{readiness.canReturn && <button disabled={pending} onClick={() => send({ type: 'return-next' })}>Return to play</button>}{!readiness.canReturn && readiness.needsChips && <button disabled={pending} onClick={() => setSheet('rebuy')}>Add chips</button>}</div>
        ) : canStartHand ? (
          <div className="next-hand-control">
            <div className="result-summary"><span><Check size={13} /> {state.phase === 'waiting' ? 'Everyone ready?' : 'Hand complete'}</span><p>{state.hand?.resultSummary ?? 'Deal your first hand when everyone is seated.'}</p></div>
            <button disabled={pending} onClick={() => send({ type: 'new-hand' })}><Play size={19} fill="currentColor" /> {state.phase === 'waiting' ? 'Start first hand' : 'New hand'}</button>
          </div>
        ) : (
          <WaitingState state={state} me={me} />
        )}
      </section>

      <nav className="room-footer">
        <button onClick={() => setSheet('ledger')}><Clock3 size={18} /><span>History</span></button>
        <button disabled={me.seat === null || reviewPhase} onClick={() => setSheet('rebuy')}><Plus size={18} /><span>Add chips</span></button>
        <span className="footer-stack"><small>{state.phase === 'closed' ? 'Your net result' : 'Your stack'}</small><strong>{formatChips(state.phase === 'closed' ? me.cashOut - me.buyIn : me.stack)}</strong></span>
      </nav>

      <AnimatePresence>
        {sheet === 'share' && <ShareSheet state={state} onClose={() => setSheet(null)} />}
        {sheet === 'ledger' && <LedgerSheet state={state} onClose={() => setSheet(null)} />}
        {sheet === 'menu' && <MenuSheet state={state} me={me} pending={pending} send={send} soundEnabled={turnAlert.enabled} toggleSound={turnAlert.toggle} chipSound={chips.enabled} toggleChips={chips.toggle} openManage={() => setSheet('manage')} openResults={() => setSheet('results')} onClose={() => setSheet(null)} onExit={onExit} />}
        {sheet === 'raise' && actions && <RaiseSheet state={state} me={me} actions={actions} pending={pending} send={sendBet} onClose={() => setSheet(null)} />}
        {sheet === 'showdown' && <ShowdownSheet state={state} pending={pending} send={send} onClose={() => setSheet(null)} />}
        {sheet === 'manage' && <Sheet title="Seats & host controls" subtitle="Match the real table. Keep changes transparent." onClose={() => setSheet(null)}><ManagePanel state={state} me={me} pending={pending} send={send} /></Sheet>}
        {sheet === 'results' && <Sheet title={state.phase === 'closed' ? 'Final results' : 'Review the night'} subtitle={`Room ${state.code} · ${state.hand?.number ?? 0} hand${state.hand?.number === 1 ? '' : 's'}`} onClose={() => setSheet(null)}><ResultsPanel state={state} me={me} pending={pending} send={send} /></Sheet>}
        {sheet === 'rebuy' && <RebuySheet state={state} me={me} pending={pending} send={send} onClose={() => setSheet(null)} />}
      </AnimatePresence>
    </main>
  )
}

function LoadingRoom({ code, connection }: { code: string; connection: ConnectionState }) {
  return <main className="loading-room"><Brand /><LoaderCircle className="spin" size={28} /><h1>Opening room {code}</h1><p>{connection === 'reconnecting' ? 'Restoring your seat…' : 'Connecting securely…'}</p></main>
}

function ConnectionBadge({ state }: { state: ConnectionState }) {
  return <span className={`connection connection--${state}`} title={state}>{state === 'connected' ? <i className="presence presence--online" /> : state === 'offline' ? <WifiOff size={15} /> : <RefreshCw className="spin" size={15} />}<span>{state === 'connected' ? 'Connected' : state}</span></span>
}

const seatPosition = (seat: number, mySeat: number | null, maxSeats: number) => {
  const baseSeat = mySeat ?? 0
  const relative = (seat - baseSeat + maxSeats) % maxSeats
  const angle = Math.PI / 2 + relative * (Math.PI * 2 / maxSeats)
  const x = Math.cos(angle)
  const y = Math.sin(angle)
  const mobileSeat = maxSeats === 10 ? [[50, 88], [16, 80], [14, 60], [14, 40], [16, 20], [50, 8], [84, 20], [86, 40], [86, 60], [84, 80]][relative] : null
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

const headsUpSeatPosition = (isMe: boolean) => ({
  '--seat-left': '50%',
  '--seat-top': isMe ? '88%' : '12%',
  '--seat-left-mobile': '50%',
  '--seat-top-mobile': isMe ? '86%' : '14%',
  '--bet-x': isMe ? '-18px' : '18px',
  '--bet-y': '-67px',
  '--bet-x-mobile': isMe ? '-18px' : '18px',
  '--bet-y-mobile': isMe ? '-80px' : '-100px',
} as CSSProperties)

function PokerTable({ state, me, send, pending, shove }: { shove?: HandAction; state: RoomState; me: Player; send: (command: GameCommand) => boolean; pending: boolean }) {
  const occupied = new Map(state.players.filter((player) => player.seat !== null).map((player) => [player.seat, player]))
  const pot = state.hand?.pots.reduce((sum, item) => sum + item.amount, 0) ?? 0
  const actor = state.players.find((player) => player.id === state.hand?.actorPlayerId)
  const dealer = state.players.find((player) => player.id === state.hand?.dealerPlayerId)
  const phaseLabel = phaseName(state.phase)
  const streetIndex = state.hand ? ['preflop', 'flop', 'turn', 'river'].indexOf(state.hand.street) : -1

  return (
    <section className={`table-stage ${occupied.size > 6 || me.seat === null ? 'table-stage--crowded' : ''}`} aria-label="Poker table">
      <div className="table-felt">
        <div className="felt-line" />
        <div className="table-center">
          {state.hand && state.phase !== 'hand-complete' && (
            <div className="street-progress" aria-label={`Current street: ${state.hand.street}`}>
              {['Pre', 'Flop', 'Turn', 'River'].map((label, index) => <span aria-current={index === streetIndex ? 'step' : undefined} className={index === streetIndex ? 'current' : index < streetIndex ? 'complete' : ''} key={label}>{label}</span>)}
            </div>
          )}
          <span className="street-label">{phaseLabel}</span>
          {state.hand ? <><div className="pot-lockup"><span className="chip-stack" aria-hidden="true"><i /><i /><i /></span><strong className="pot-value">{formatChips(pot)}</strong></div><small>{state.phase === 'hand-complete' ? 'last pot' : 'total pot'}</small></> : <><strong className="pot-value pot-value--logo">{me.seat === null ? 'Take a seat.' : 'Ready when you are.'}</strong><small>Physical cards · Virtual chips</small></>}
          {actor && <div className="turn-copy"><span className="pulse-dot" /> {actor.id === me.id ? 'Your turn' : `${actor.name} to act`}</div>}
          {state.phase === 'preparing' && dealer && <div className="turn-copy">{dealer.id === me.id ? 'Deal the cards' : `${dealer.name} is dealing`}</div>}
        </div>
      </div>

      {shove && <AllInPush key={shove.id} name={state.players.find(p => p.id === shove.playerId)?.name ?? 'Player'} />}
      {Array.from({ length: state.settings.maxSeats }, (_, seat) => {
        const player = occupied.get(seat)
        const isActive = player?.id === state.hand?.actorPlayerId
        const isDealer = player?.id === state.hand?.dealerPlayerId
        const completedHand = ['hand-complete', 'reviewing', 'closed'].includes(state.phase)
        const folded = Boolean(!completedHand && player && state.hand?.foldedPlayerIds.includes(player.id))
        const allIn = Boolean(!completedHand && player && state.hand?.allInPlayerIds.includes(player.id))
        const bet = !completedHand && player && state.hand ? state.hand.streetContributions[player.id] ?? 0 : 0
        const isSmallBlind = player?.id === state.hand?.smallBlindPlayerId
        const isBigBlind = player?.id === state.hand?.bigBlindPlayerId
        const lastAction = !completedHand && player ? [...(state.hand?.actions ?? [])].reverse().find((action) => action.playerId === player.id && ['fold', 'check', 'call', 'bet', 'raise', 'all-in'].includes(action.type)) : null
        const participation = player && (player.returnNext ? 'Returning next hand' : player.sitOutNext ? 'Sitting out next hand' : player.sittingOut ? 'Sitting out' : null)
        const status = participation ?? (folded ? 'Folded' : allIn ? 'All-in' : player?.sittingOut ? 'Sitting out' : lastAction ? ({ check: 'Checked', call: 'Called', bet: 'Bet', raise: 'Raised', fold: 'Folded', 'all-in': 'All-in' } as const)[lastAction.type as 'check' | 'call' | 'bet' | 'raise' | 'fold' | 'all-in'] : null)
        const statusAmount = lastAction && ['call', 'bet', 'raise', 'all-in'].includes(lastAction.type)
          ? lastAction.toAmount ?? lastAction.amount
          : null
        return (
          <div
            className={`seat-wrap ${occupied.size === 2 && player ? 'seat-wrap--heads-up' : ''}`}
            style={player && occupied.size === 2 ? headsUpSeatPosition(player.id === me.id) : seatPosition(seat, me.seat, state.settings.maxSeats)}
            data-shoving={player && shove?.playerId === player.id ? true : undefined}
            key={seat}
          >
            {player ? (
              <motion.div layout className={`seat ${bet > 0 ? 'seat--has-contribution' : ''} ${player.id === me.id ? 'seat--me' : ''} ${isActive ? 'seat--active' : ''} ${folded ? 'seat--folded' : ''} ${player.sittingOut ? 'seat--out' : ''}`}>
                <span className="seat__avatar">{player.name.slice(0, 1).toUpperCase()}<i className={`presence ${player.connected ? 'presence--online' : ''}`} /></span>
                <div className="seat__content">
                  <div className="seat__top"><strong>{player.id === me.id ? 'You' : player.name}</strong>{isBigBlind && <span className="position-badge">BB</span>}{isSmallBlind && bet === 0 && <span className="position-badge">SB</span>}</div>
                  <span className="seat__stack">{formatChips(player.stack)}</span>
                  {state.phase === 'waiting' && <small className="seat-number">Seat {seat + 1}{player.isHost ? ' · Host' : ''}</small>}
                  {status && <small className="seat__status">{status}{statusAmount ? ` ${formatChips(statusAmount)}` : ''}</small>}
                  {bet > 0 && <span className="seat__contribution">{isSmallBlind && <span className="position-badge">SB</span>}<strong>{formatChips(bet)}</strong></span>}
                </div>
                {isDealer && <span className="dealer-chip">D</span>}
              </motion.div>
            ) : (
              <button className="empty-seat" disabled={me.seat !== null || pending || !['waiting', 'hand-complete'].includes(state.phase)} onClick={() => send({ type: 'take-seat', seat })} aria-label={`Take seat ${seat + 1}`}><Plus size={17} /><span>{seat + 1}</span></button>
            )}
          </div>
        )
      })}
    </section>
  )
}

function phaseName(phase: RoomPhase) {
  const names: Record<RoomPhase, string> = {
    waiting: 'Waiting for players', preparing: 'Deal physical cards', preflop: 'Preflop', 'await-flop': 'Deal the flop', flop: 'Flop', 'await-turn': 'Deal the turn', turn: 'Turn', 'await-river': 'Deal the river', river: 'River', runout: 'All-in runout', showdown: 'Showdown', 'hand-complete': 'Hand complete', paused: 'Table paused', reviewing: 'Reviewing results', closed: 'Session closed',
  }
  return names[phase]
}

function DealerTask({ task, pending, onConfirm }: { task: { label: string; hint: string }; pending: boolean; onConfirm: () => void }) {
  return (
    <div className="dealer-task">
      <div><span className="task-kicker">Dealer action</span><strong>{task.hint}</strong></div>
      <button disabled={pending} onClick={onConfirm}>{pending ? <LoaderCircle className="spin" size={18} /> : <Check size={19} />} {task.label}</button>
    </div>
  )
}

function ActionDock({ state, actions, pending, send, openRaise }: { state: RoomState; actions: NonNullable<ReturnType<typeof legalActions>>; pending: boolean; send: (command: GameCommand) => boolean; openRaise: () => void }) {
  const pot = state.hand?.pots.reduce((sum, item) => sum + item.amount, 0) ?? 0
  return (
    <div className="action-dock">
      <div className="action-context">
        <div className="action-context__turn">
          <span><i className="pulse-dot" /> Your turn</span>
          <strong>{actions.toCall > 0 ? `${formatChips(actions.toCall)} to call` : 'Free to check'}</strong>
        </div>
        <div className="action-context__pot"><span>Pot</span><strong>{formatChips(pot)}</strong></div>
      </div>
      <div className="action-buttons">
        <button className="action action--fold" disabled={pending} onClick={() => send({ type: 'fold' })}>Fold</button>
        <button className="action action--call" disabled={pending} onClick={() => send(actions.canCheck ? { type: 'check' } : { type: 'call' })}>{actions.canCheck ? 'Check' : `Call ${formatChips(actions.toCall)}`}</button>
        <button className="action action--raise" disabled={pending || !actions.canRaise} onClick={openRaise}>{actions.canRaise ? (state.hand?.currentBet ? 'Raise' : 'Bet') : 'No raise'}</button>
      </div>
    </div>
  )
}

function WaitingState({ state, me }: { state: RoomState; me: Player }) {
  const actor = state.players.find((player) => player.id === state.hand?.actorPlayerId)
  const message = state.phase === 'showdown' ? 'Dealer is choosing the winner'
    : state.phase === 'preparing' ? 'Waiting for the dealer to finish dealing'
      : state.phase.startsWith('await-') || state.phase === 'runout' ? 'Waiting for the physical board'
        : actor ? `Waiting for ${actor.name}`
          : state.players.filter((player) => player.seat !== null).length < 2 ? 'Waiting for another player'
            : me.sittingOut ? 'You’re sitting out' : 'Waiting for the next hand'
  return <div className="waiting-control waiting-control--detail"><span className="pulse-dot" /><div><span>{actor && !actor.connected ? `${actor.name} disconnected — waiting to reconnect` : message}</span><small>{state.events[state.events.length - 1]?.message}</small></div></div>
}

function Sheet({ title, subtitle, onClose, children, wide = false, variant }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean; variant?: 'raise' }) {
  const backdropRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const oldOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const dialog = dialogRef.current
    dialog?.focus()
    const viewport = window.visualViewport
    const resize = () => {
      backdropRef.current?.style.setProperty('--sheet-height', `${viewport?.height ?? window.innerHeight}px`)
      backdropRef.current?.style.setProperty('--sheet-top', `${viewport?.offsetTop ?? 0}px`)
    }
    resize()
    viewport?.addEventListener('resize', resize)
    viewport?.addEventListener('scroll', resize)
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); return }
      if (event.key !== 'Tab' || !dialog) return
      const items = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href], [tabindex="0"]')].filter((element) => element.getClientRects().length)
      const first = items[0], last = items[items.length - 1]
      if (!first) { event.preventDefault(); return }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', handleKey)
    return () => { viewport?.removeEventListener('resize', resize); viewport?.removeEventListener('scroll', resize); document.body.style.overflow = oldOverflow; document.removeEventListener('keydown', handleKey); previous?.focus() }
  }, [])
  return (
    <motion.div ref={backdropRef} className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <motion.section ref={dialogRef} tabIndex={-1} className={`sheet ${wide ? 'sheet--wide' : ''} ${variant ? `sheet--${variant}` : ''}`} initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 28, stiffness: 330 }} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet__handle" />
        <header className="sheet__header"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={21} /></button></header>
        <div className="sheet__body">{children}</div>
      </motion.section>
    </motion.div>
  )
}

function RaiseSheet({ state, me, actions, pending, send, onClose }: { state: RoomState; me: Player; actions: NonNullable<ReturnType<typeof legalActions>>; pending: boolean; send: (command: GameCommand) => boolean; onClose: () => void }) {
  const pot = state.hand?.pots.reduce((sum, item) => sum + item.amount, 0) ?? 0
  const minimum = actions.minimumRaiseTo ?? actions.maximumTo
  const chipStep = Math.max(1, state.settings.bigBlind)
  const [amount, setAmount] = useState(minimum)
  const [selectedPreset, setSelectedPreset] = useState('min')
  const quickAmounts = useMemo(() => getBetPresets({
    pot,
    toCall: actions.toCall,
    currentBet: state.hand?.currentBet ?? 0,
    minimum,
    maximum: actions.maximumTo,
  }), [actions.maximumTo, actions.toCall, minimum, pot, state.hand?.currentBet])
  const clamped = Math.max(minimum, Math.min(actions.maximumTo, Number.isFinite(amount) ? amount : minimum))
  const isAllIn = clamped === actions.maximumTo
  const sliderProgress = actions.maximumTo === minimum ? 100 : ((clamped - minimum) / (actions.maximumTo - minimum)) * 100

  const chooseAmount = (value: number, preset: string | null = null) => {
    setAmount(Math.max(minimum, Math.min(actions.maximumTo, Math.round(value))))
    setSelectedPreset(preset ?? '')
  }

  const submit = () => {
    if (send(isAllIn ? { type: 'all-in' } : { type: 'raise', to: clamped })) onClose()
  }

  return (
    <Sheet title={state.hand?.currentBet ? 'Raise' : 'Bet'} subtitle={`Pot ${formatChips(pot)} · Stack ${formatChips(me.stack)}${actions.toCall ? ` · Call ${formatChips(actions.toCall)}` : ''}`} onClose={onClose} variant="raise">
      <div className="raise-amount"><span>{state.hand?.currentBet ? 'Raise to' : 'Bet amount'}</span><strong>{formatChips(clamped)}</strong></div>
      <p className="raise-explanation">Add {formatChips(clamped - (state.hand?.streetContributions[me.id] ?? 0))} chips · Total bet {formatChips(clamped)}</p>

      <div className="quick-bets" aria-label="Quick bet sizes">
        {quickAmounts.map((preset) => (
          <button aria-pressed={selectedPreset === preset.id} className={selectedPreset === preset.id ? 'active' : ''} key={preset.id} onClick={() => chooseAmount(preset.value, preset.id)}>
            <span>{preset.label}</span>
            <small>{formatChips(preset.value)}</small>
          </button>
        ))}
      </div>

      <div className="amount-editor">
        <button aria-label={`Decrease by ${formatChips(chipStep)}`} onClick={() => chooseAmount(clamped - chipStep)}><Minus size={20} /></button>
        <label>
          <span>Exact chips</span>
          <input className="exact-amount" aria-label="Exact chip amount" inputMode="numeric" value={amount} onFocus={(event) => event.currentTarget.select()} enterKeyHint="done" onChange={(event) => { setAmount(Number(event.target.value.replace(/\D/g, ''))); setSelectedPreset('') }} onBlur={() => chooseAmount(amount)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
        </label>
        <button aria-label={`Increase by ${formatChips(chipStep)}`} onClick={() => chooseAmount(clamped + chipStep)}><Plus size={20} /></button>
      </div>

      <div className="slider-row">
        <span>{formatChips(minimum)}</span>
        <input className="raise-slider" style={{ '--raise-progress': `${sliderProgress}%` } as CSSProperties} aria-label="Raise amount slider" type="range" min={minimum} max={actions.maximumTo} step={1} value={clamped} onChange={(event) => chooseAmount(Number(event.target.value))} />
        <span>{formatChips(actions.maximumTo)}</span>
      </div>
      <button className="sheet-primary" disabled={pending} onClick={submit}>{isAllIn ? `All-in ${formatChips(clamped)}` : `${state.hand?.currentBet ? 'Raise' : 'Bet'} to ${formatChips(clamped)}`}</button>
    </Sheet>
  )
}

function ShowdownSheet({ state, pending, send, onClose }: { state: RoomState; pending: boolean; send: (command: GameCommand) => boolean; onClose: () => void }) {
  const pots = state.hand?.pots ?? []
  const [winners, setWinners] = useState<Record<number, string[]>>({})
  const toggle = (potIndex: number, playerId: string) => setWinners((current) => ({
    ...current,
    [potIndex]: current[potIndex]?.includes(playerId) ? current[potIndex].filter((id) => id !== playerId) : [...(current[potIndex] ?? []), playerId],
  }))
  const ready = pots.length > 0 && pots.every((_, index) => (winners[index]?.length ?? 0) > 0)
  const simple = pots.length === 1 && winners[0]?.length === 1 ? state.players.find((player) => player.id === winners[0][0]) : null
  const submit = () => {
    if (!ready) return
    if (send({ type: 'award-pots', awards: pots.map((_, potIndex) => ({ potIndex, winnerIds: winners[potIndex] })) })) onClose()
  }

  return (
    <Sheet title="Choose the winners" subtitle="Use the physical cards. Tap multiple players for a tie." onClose={onClose} wide>
      <div className="pots-list">
        {pots.map((pot, index) => (
          <section className="award-pot" key={index}>
            <header><span>{index === 0 ? 'Main pot' : `Side pot ${index}`}</span><strong>{formatChips(pot.amount)}</strong></header>
            <div className="winner-grid">
              {pot.eligiblePlayerIds.map((id) => {
                const player = state.players.find((candidate) => candidate.id === id)!
                const selected = winners[index]?.includes(id)
                return <button className={selected ? 'selected' : ''} key={id} onClick={() => toggle(index, id)}><span>{player.name.slice(0, 1).toUpperCase()}</span><strong>{player.name}</strong>{selected && <Check size={17} />}</button>
              })}
            </div>
          </section>
        ))}
      </div>
      <button className="sheet-primary" disabled={!ready || pending} onClick={submit}>{simple ? `Award ${formatChips(pots[0].amount)} to ${simple.name}` : ready ? `Award ${pots.length} pot${pots.length === 1 ? '' : 's'}` : 'Choose every pot winner'}</button>
    </Sheet>
  )
}

function ShareSheet({ state, onClose }: { state: RoomState; onClose: () => void }) {
  const url = `${location.origin}/room/${state.code}`
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  const [shareError, setShareError] = useState('')
  useEffect(() => { void QRCode.toDataURL(url, { width: 280, margin: 1, color: { dark: '#071c17', light: '#ffffff' } }).then(setQr) }, [url])
  const copy = async () => { try { await navigator.clipboard.writeText(url); setShareError(''); setCopied(true) } catch { setShareError('Copy is unavailable. Share the room code above instead.') } }
  const share = async () => { try { if (navigator.share) await navigator.share({ title: 'Join my poker table', text: `Join room ${state.code}`, url }); else await copy() } catch (error) { if (!(error instanceof Error && error.name === 'AbortError')) setShareError('Sharing is unavailable. Use the room code instead.') } }
  return (
    <Sheet title="Invite your friends" subtitle={state.joinsLocked ? "Joining is locked. The host can reopen it in Table menu." : "Scan the QR or share the private room link."} onClose={onClose}>
      <div className="qr-wrap">{qr ? <img src={qr} alt={`QR code for room ${state.code}`} /> : <LoaderCircle className="spin" />}</div>
      <div className="share-code"><span>Room code</span><strong>{state.code}</strong></div>
      {shareError && <InlineError>{shareError}</InlineError>}
      <div className="share-actions"><button onClick={copy}>{copied ? <Check size={18} /> : <Copy size={18} />}{copied ? 'Copied' : 'Copy link'}</button><button className="accent" onClick={share}><Share2 size={18} /> Share</button></div>
    </Sheet>
  )
}

function LedgerSheet({ state, onClose }: { state: RoomState; onClose: () => void }) {
  const [tab, setTab] = useState<'ledger' | 'log'>('ledger')
  const balance = roomChipBalance(state)
  const downloadCsv = () => {
    const rows = [
      ['Player', 'Buy-in', 'Cash-out', 'Stack', 'Net'],
      ...state.players.filter((player) => player.buyIn > 0).map((player) => [player.name, player.buyIn, player.cashOut, player.stack, player.cashOut + player.stack - player.buyIn]),
    ]
    const csv = rows.map((row) => row.map((value) => `"${(typeof value === 'string' && /^[=+@\-]/.test(value.trimStart()) ? `'${value}` : String(value)).replaceAll('"', '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `poker-offline-${state.code}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }
  return (
    <Sheet title="Session" subtitle={`Room ${state.code} · ${state.hand?.number ?? 0} hand${state.hand?.number === 1 ? '' : 's'}`} onClose={onClose} wide>
      <div className="segmented sheet-tabs"><button className={tab === 'ledger' ? 'active' : ''} onClick={() => setTab('ledger')}>Ledger</button><button className={tab === 'log' ? 'active' : ''} onClick={() => setTab('log')}>Action log</button></div>
      {tab === 'ledger' ? <>
        <div className="ledger-balance"><ShieldCheck size={19} /><div><strong>{balance.balanced ? 'Every chip accounted for' : 'Balance needs attention'}</strong><span>{formatChips(balance.totalIn)} total chips issued</span></div></div>
        <div className="ledger-table">
          <div className="ledger-row ledger-head"><span>Player</span><span>Buy-in</span><span>Stack</span><span>Net</span></div>
          {[...state.players].filter((player) => player.buyIn > 0).sort((a, b) => (b.cashOut + b.stack - b.buyIn) - (a.cashOut + a.stack - a.buyIn)).map((player) => {
            const net = player.cashOut + player.stack - player.buyIn
            return <div className="ledger-row" key={player.id}><strong>{player.name}</strong><span>{formatChips(player.buyIn)}</span><span>{formatChips(player.stack)}</span><span className={net >= 0 ? 'positive' : 'negative'}>{net > 0 ? '+' : ''}{formatChips(net)}</span></div>
          })}
        </div>
        <button className="export-button" onClick={downloadCsv}><CircleDollarSign size={17} /> Download ledger CSV</button>
      </> : <div className="event-log">{[...state.events].reverse().map((event) => <div key={event.id}><span>{new Date(event.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><p>{event.message}</p></div>)}</div>}
    </Sheet>
  )
}

function RebuySheet({ state, me, pending, send, onClose }: { state: RoomState; me: Player; pending: boolean; send: (command: GameCommand) => boolean; onClose: () => void }) {
  const [amount, setAmount] = useState(state.settings.defaultBuyIn)
  const unavailable = me.pendingRebuy > 0 || me.queuedRebuy > 0
  const submit = () => { if (send({ type: 'request-rebuy', amount })) onClose() }
  return (
    <Sheet title="Add chips" subtitle={`Current stack ${formatChips(me.stack)}`} onClose={onClose}>
      {unavailable ? <div className="ledger-balance"><Clock3 size={20} /><div><strong>Rebuy already requested</strong><span>The host will approve it for the next hand.</span></div></div> : <>
        <div className="raise-amount"><span>Add to stack</span><strong>{formatChips(amount)}</strong></div>
        <div className="quick-bets">{[0.5, 1, 2].map((multiple) => { const value = Math.round(state.settings.defaultBuyIn * multiple); return <button key={multiple} className={amount === value ? 'active' : ''} onClick={() => setAmount(value)}>{multiple}×</button> })}</div>
        <Field label="Chip amount"><input className="exact-amount" inputMode="numeric" value={amount} onChange={(event) => setAmount(Number(event.target.value.replace(/\D/g, '')))} /></Field>
        <button className="sheet-primary" disabled={pending || amount < state.settings.minBuyIn || amount > state.settings.maxBuyIn} onClick={submit}>Request {formatChips(amount)} chips</button>
        <p className="sheet-note">Host approval is required. Chips requested during a hand are added after it ends.</p>
      </>}
    </Sheet>
  )
}

function MenuSheet({ state, me, pending, send, onClose, onExit, soundEnabled, toggleSound, chipSound, toggleChips, openManage, openResults }: { state: RoomState; me: Player; pending: boolean; send: (command: GameCommand) => boolean; onClose: () => void; onExit: () => void; soundEnabled: boolean; toggleSound: () => void; chipSound: boolean; toggleChips: () => void; openManage: () => void; openResults: () => void }) {
  const betweenHands = state.phase === 'waiting' || state.phase === 'hand-complete'
  const doCommand = (command: GameCommand) => { if (send(command)) onClose() }
  return (
    <Sheet title="Table menu" subtitle={`${me.name} · Seat ${me.seat === null ? 'not selected' : me.seat + 1}`} onClose={onClose}>
      <p className="sheet-note">Rooms are saved for 30 days after activity. Reconnecting preserves your seat and chips. {state.expiresAt && <>Current expiry: {new Date(state.expiresAt).toLocaleDateString()}. </>}Download the ledger to keep a permanent copy.</p>
      <div className="menu-list">
        {me.isHost && state.phase !== 'closed' && <button disabled={pending} onClick={() => doCommand({ type: 'set-room-lock', locked: !state.joinsLocked })}><span className="menu-icon"><UsersRound size={19} /></span><div><strong>{state.joinsLocked ? 'Reopen joining' : 'Lock joining'}</strong><small>{state.joinsLocked ? 'Table is locked. Existing players can still reconnect.' : 'Anyone with the code can join. Locks automatically at the first hand.'}</small></div></button>}
        <button onClick={toggleChips} aria-pressed={chipSound}>
          <span className="menu-icon">{chipSound ? <Volume2 size={19} /> : <VolumeX size={19} />}</span>
          <div><strong>Chip sound: {chipSound ? 'on' : 'off'}</strong><small>Play the chips on this device when you go all-in.</small></div>
        </button>
        <button onClick={toggleSound} aria-pressed={soundEnabled}><span className="menu-icon">{soundEnabled ? <Volume2 size={19} /> : <VolumeX size={19} />}</span><div><strong>Turn alerts: {soundEnabled ? 'on' : 'off'}</strong><small>A soft sound while this app is open; vibration where supported.</small></div></button>
        {state.phase !== 'closed' && <button onClick={openManage}><span className="menu-icon"><UsersRound size={19} /></span><div><strong>Seats & host controls</strong><small>Change seats, transfer hosting, or review a correction.</small></div><ChevronRight size={18} /></button>}
        <button onClick={openResults}><span className="menu-icon"><Flag size={19} /></span><div><strong>{state.phase === 'closed' ? 'Final results' : 'End-of-night results'}</strong><small>Review buy-ins, cash-outs, and the session summary.</small></div><ChevronRight size={18} /></button>
        {me.seat !== null && !['closed', 'reviewing'].includes(state.phase) && <button disabled={pending} onClick={() => doCommand(me.sittingOut || me.sitOutNext ? { type: 'return-next' } : { type: 'sit-out-next' })}><span className="menu-icon"><Clock3 size={19} /></span><div><strong>{me.sittingOut || me.sitOutNext ? 'Return next hand' : 'Sit out next hand'}</strong><small>Your stack stays safe.</small></div><ChevronRight size={18} /></button>}
        {me.isHost && !['closed', 'reviewing'].includes(state.phase) && <button disabled={pending} onClick={() => doCommand(state.phase === 'paused' ? { type: 'resume' } : { type: 'pause' })}><span className="menu-icon">{state.phase === 'paused' ? <Play size={19} /> : <Pause size={19} />}</span><div><strong>{state.phase === 'paused' ? 'Resume table' : 'Pause table'}</strong><small>Stops all player actions.</small></div><ChevronRight size={18} /></button>}
        {me.seat !== null && <button disabled={!betweenHands || pending} onClick={() => doCommand({ type: 'leave-seat' })}><span className="menu-icon"><LogOut size={19} /></span><div><strong>Cash out & leave seat</strong><small>{betweenHands ? `Record ${formatChips(me.stack)} as your cash-out.` : 'Available after this hand.'}</small></div><ChevronRight size={18} /></button>}
        <button onClick={() => { onClose(); onExit() }}><span className="menu-icon"><ArrowLeft size={19} /></span><div><strong>Leave this screen</strong><small>Your seat remains reserved.</small></div><ChevronRight size={18} /></button>
      </div>
    </Sheet>
  )
}

export default App
