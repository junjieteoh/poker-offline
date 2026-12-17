import { useEffect, useState } from 'react'
import { Check, ChevronRight, Copy, RefreshCw } from 'lucide-react'
import { formatChips, roomChipBalance } from '../engine/game'
import type { GameCommand, Player, RoomState } from '../shared/types'

type Props = { state: RoomState; me: Player; pending: boolean; send: (command: GameCommand) => boolean }

export function ResultsPanel({ state, me, pending, send }: Props) {
  const [reason, setReason] = useState('')
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  const players = state.players.filter(p => p.buyIn > 0)
  const confirmed = state.review?.confirmedPlayerIds ?? []
  const missing = players.filter(p => !confirmed.includes(p.id))
  const closed = state.phase === 'closed'
  const review = state.phase === 'reviewing'
  const between = ['waiting', 'hand-complete'].includes(state.phase)
  const balance = roomChipBalance(state)
  const summary = [`Poker Offline · Room ${state.code}`, `${state.hand?.number ?? 0} hands · ${closed ? 'Final results' : 'Results for review'}`, ...players.map(p => `${p.name}: in ${formatChips(p.buyIn)}, out ${formatChips(p.cashOut + p.stack)}, net ${p.cashOut + p.stack - p.buyIn > 0 ? '+' : ''}${formatChips(p.cashOut + p.stack - p.buyIn)}`), 'All amounts are virtual chips.', [...state.events].reverse().find(e => e.type === 'session-closed')?.message].filter(Boolean).join('\n')
  const copy = async () => { try { await navigator.clipboard.writeText(summary); setCopied(true); setCopyError('') } catch { setCopyError('Copy is unavailable. You can select and copy the summary below.') } }
  return <div className="session-panel">
    <p className="session-intro">{closed ? 'The night is wrapped up. Every remaining stack has been recorded as a cash-out.' : review ? 'Play is on hold. Check your buy-ins and total chips out, then confirm your result.' : 'Finish the hand, resolve any rebuys, then invite everyone to review their results.'}</p>
    <div className="results-list">{players.map(p => {
      const net = p.cashOut + p.stack - p.buyIn
      return <div className={`result-player ${p.id === me.id ? 'result-player--me' : ''}`} key={p.id}>
        <div><strong>{p.name}{p.id === me.id ? ' (you)' : ''}</strong><span className={net >= 0 ? 'positive' : 'negative'}>{net > 0 ? '+' : ''}{formatChips(net)}</span></div>
        <small>In {formatChips(p.buyIn)} · Out {formatChips(p.cashOut + p.stack)}{review && ` · ${confirmed.includes(p.id) ? 'Confirmed' : 'Awaiting review'}`}</small>
      </div>
    })}</div>
    <p className="sheet-note">{balance.balanced ? 'Every chip is accounted for.' : 'Chip totals need attention.'} All amounts are virtual chips. “Out” includes earlier cash-outs and your remaining stack.</p>
    {review && me.buyIn > 0 && <button className="sheet-primary" disabled={pending || confirmed.includes(me.id)} onClick={() => send({ type: 'confirm-result' })}><Check size={18} /> {confirmed.includes(me.id) ? 'Your result is confirmed' : 'My result looks right'}</button>}
    {me.isHost && !closed && <div className="session-host-controls">
      {!review ? <button className="sheet-primary" disabled={pending || !between} onClick={() => send({ type: 'begin-review' })}>Review and end the night <ChevronRight size={18} /></button> : <>
        <p className="sheet-note">{players.length - missing.length} of {players.length} players confirmed.</p>
        {missing.length > 0 && <details className="summary-details"><summary>A player cannot confirm?</summary><label className="field"><span>Explain why you are closing without them</span><textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={200} placeholder="e.g. Maya left early and confirmed in person." /></label></details>}
        <button className="sheet-primary" disabled={pending || (missing.length > 0 && reason.trim().length < 8)} onClick={() => send({ type: 'end-session', ...(missing.length ? { reason } : {}) })}>Close session and record cash-outs</button>
        <button className="secondary-button" disabled={pending} onClick={() => send({ type: 'cancel-review' })}><RefreshCw size={17} /> Resume playing</button>
      </>}
    </div>}
    {closed && <>
      <button className="sheet-primary" onClick={copy}><Copy size={18} /> {copied ? 'Summary copied' : 'Copy session summary'}</button>
      {copyError && <p role="alert">{copyError}</p>}
      <details className="summary-details"><summary>View shareable summary</summary><pre>{summary}</pre></details>
    </>}
  </div>
}

export function ManagePanel({ state, me, pending, send }: Props) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer) }, [])
  const [task, setTask] = useState<'seats' | 'host' | 'correction'>('seats')
  const [target, setTarget] = useState('')
  const [from, setFrom] = useState(me.id)
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState<GameCommand | null>(null)
  const between = ['waiting', 'hand-complete'].includes(state.phase)
  const host = state.players.find(p => p.id === state.hostPlayerId)!
  const recoverable = !host.connected && host.disconnectedAt && now - host.disconnectedAt >= 60000
  const actor = state.players.find(p => p.id === state.hand?.actorPlayerId)
  const numeric = Number(amount)
  const source = state.players.find(p => p.id === from)
  const destination = state.players.find(p => p.id === to)
  const eligible = state.players.filter(p => p.seat !== null)
  return <div className="session-panel">
    <div className="segmented"><button aria-pressed={task === 'seats'} className={task === 'seats' ? 'active' : ''} onClick={() => { setTask('seats'); setConfirm(null) }}>My seat</button><button aria-pressed={task === 'host'} className={task === 'host' ? 'active' : ''} onClick={() => { setTask('host'); setConfirm(null) }}>Host</button><button aria-pressed={task === 'correction'} className={task === 'correction' ? 'active' : ''} onClick={() => { setTask('correction'); setConfirm(null) }}>Corrections</button></div>
    {task === 'seats' && <>
      <p className="session-intro">Match your seat to the physical table. Seat numbers run clockwise; your phone always places you at the bottom.</p>
      <div className="seat-picker">{Array.from({ length: state.settings.maxSeats }, (_, seat) => {
        const player = state.players.find(p => p.seat === seat)
        return <button key={seat} aria-pressed={me.seat === seat} disabled={pending || !between || Boolean(player && player.id !== me.id)} onClick={() => send({ type: 'take-seat', seat })}><strong>{seat + 1}</strong><small>{player?.name ?? 'Open'}</small></button>
      })}</div>
      {!between && <p className="sheet-note">Seats can be changed between hands.</p>}
    </>}
    {task === 'host' && <>
      <p className="session-intro">{host.name} is the host. {host.connected ? 'Connected to the table.' : 'Disconnected. A seated player can recover hosting after one minute.'}</p>
      {me.isHost ? <>
        <label className="field"><span>Transfer hosting to</span><select value={target} onChange={e => { setTarget(e.target.value); setConfirm(null) }}><option value="">Choose a connected player</option>{eligible.filter(p => p.id !== me.id && p.connected).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <button className="secondary-button" disabled={pending || !target} onClick={() => setConfirm({ type: 'transfer-host', playerId: target })}>Review host transfer</button>
      </> : <button className="secondary-button" disabled={pending || !recoverable || me.seat === null} onClick={() => setConfirm({ type: 'claim-host' })}>Recover hosting</button>}
    </>}
    {task === 'correction' && <>
      {!me.isHost ? <p className="session-intro">Ask {host.name} to make a correction. Every change is recorded in History for everyone to see.</p> : <>
        <p className="session-intro">Agree on the correction with the table first. No chips are created or removed; every correction includes your explanation.</p>
        <label className="field"><span>Reason, visible to everyone</span><textarea value={reason} maxLength={200} onChange={e => { setReason(e.target.value); setConfirm(null) }} placeholder="Describe what happened and what you agreed." /></label>
        {state.correction && <div className="correction-option"><p>{state.correction.label}</p><button className="secondary-button" disabled={pending || reason.trim().length < 8} onClick={() => setConfirm({ type: 'host-rewind', reason })}>Reverse the last action</button></div>}
        {actor && !actor.connected && state.phase !== 'paused' && <button className="secondary-button" disabled={pending || reason.trim().length < 8} onClick={() => setConfirm({ type: 'host-fold', playerId: actor.id, reason })}>Record {actor.name}’s agreed fold</button>}
        {(between || state.phase === 'reviewing') && <>
          <div className="field-row"><label className="field"><span>Chips from</span><select value={from} onChange={e => { setFrom(e.target.value); setConfirm(null) }}>{eligible.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className="field"><span>Chips to</span><select value={to} onChange={e => { setTo(e.target.value); setConfirm(null) }}><option value="">Choose player</option>{eligible.filter(p => p.id !== from).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>
          <label className="field"><span>Amount</span><input inputMode="numeric" value={amount} onChange={e => { setAmount(e.target.value.replace(/\D/g, '')); setConfirm(null) }} /></label>
          {source && destination && Number.isSafeInteger(numeric) && numeric > 0 && <p className="sheet-note">After correction: {source.name} {formatChips(source.stack - numeric)} · {destination.name} {formatChips(destination.stack + numeric)}. Result confirmations will be cleared.</p>}
          <button className="secondary-button" disabled={pending || !source || !destination || from === to || !Number.isSafeInteger(numeric) || numeric <= 0 || numeric > source.stack || reason.trim().length < 8} onClick={() => setConfirm({ type: 'correct-chips', fromPlayerId: from, toPlayerId: to, amount: numeric, reason })}>Review chip correction</button>
        </>}
      </>}
    </>}
    {confirm && <div className="confirm-panel"><strong>{confirm.type === 'correct-chips' ? `Move ${formatChips(confirm.amount)} chips from ${source?.name} to ${destination?.name}?` : confirm.type === 'transfer-host' ? `Make ${state.players.find(p => p.id === target)?.name} the host?` : confirm.type === 'claim-host' ? 'Become the table host?' : confirm.type === 'host-fold' ? `Record a fold for ${actor?.name}?` : 'Restore the table to before its last action?'}</strong><p>This change is visible to everyone and recorded in History.</p><button className="sheet-primary" disabled={pending} onClick={() => { if (send(confirm)) setConfirm(null) }}>Confirm change</button><button className="secondary-button" onClick={() => setConfirm(null)}>Cancel</button></div>}
  </div>
}
