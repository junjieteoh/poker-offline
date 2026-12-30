import { useState } from 'react'
import { Check, ChevronRight, Copy, RefreshCw } from 'lucide-react'
import { roomChipBalance } from '../../engine/table'
import { formatChips } from '../../shared/format'
import type { GameCommand } from '../../shared/protocol'
import type { Player, RoomState } from '../../shared/types'

type Props = { state: RoomState; me: Player; pending: boolean; send: (command: GameCommand) => boolean }

export function ResultsPanel({ state, me, pending, send }: Props) {
  const [reason, setReason] = useState('')
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  const players = state.players.filter((p) => p.buyIn > 0)
  const confirmed = state.review?.confirmedPlayerIds ?? []
  const missing = players.filter((p) => !confirmed.includes(p.id))
  const closed = state.phase === 'closed'
  const review = state.phase === 'reviewing'
  const between = ['waiting', 'hand-complete'].includes(state.phase)
  const balance = roomChipBalance(state)
  const summary = [
    `Poker Offline · Room ${state.code}`,
    `${state.hand?.number ?? 0} hands · ${closed ? 'Final results' : 'Results for review'}`,
    ...players.map(
      (p) =>
        `${p.name}: in ${formatChips(p.buyIn)}, out ${formatChips(p.cashOut + p.stack)}, net ${p.cashOut + p.stack - p.buyIn > 0 ? '+' : ''}${formatChips(p.cashOut + p.stack - p.buyIn)}`,
    ),
    'All amounts are virtual chips.',
    [...state.events].reverse().find((e) => e.type === 'session-closed')?.message,
  ]
    .filter(Boolean)
    .join('\n')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summary)
      setCopied(true)
      setCopyError('')
    } catch {
      setCopyError('Copy is unavailable. You can select and copy the summary below.')
    }
  }
  return (
    <div className="session-panel">
      <p className="session-intro">
        {closed
          ? 'The night is wrapped up. Every remaining stack has been recorded as a cash-out.'
          : review
            ? 'Play is on hold. Check your buy-ins and total chips out, then confirm your result.'
            : 'Finish the hand, resolve any rebuys, then invite everyone to review their results.'}
      </p>
      <div className="results-list">
        {players.map((p) => {
          const net = p.cashOut + p.stack - p.buyIn
          return (
            <div className={`result-player ${p.id === me.id ? 'result-player--me' : ''}`} key={p.id}>
              <div>
                <strong>
                  {p.name}
                  {p.id === me.id ? ' (you)' : ''}
                </strong>
                <span className={net >= 0 ? 'positive' : 'negative'}>
                  {net > 0 ? '+' : ''}
                  {formatChips(net)}
                </span>
              </div>
              <small>
                In {formatChips(p.buyIn)} · Out {formatChips(p.cashOut + p.stack)}
                {review && ` · ${confirmed.includes(p.id) ? 'Confirmed' : 'Awaiting review'}`}
              </small>
            </div>
          )
        })}
      </div>
      <p className="sheet-note">
        {balance.balanced ? 'Every chip is accounted for.' : 'Chip totals need attention.'} All amounts are
        virtual chips. “Out” includes earlier cash-outs and your remaining stack.
      </p>
      {review && me.buyIn > 0 && (
        <button
          className="sheet-primary"
          disabled={pending || confirmed.includes(me.id)}
          onClick={() => send({ type: 'confirm-result' })}
        >
          <Check size={18} />{' '}
          {confirmed.includes(me.id) ? 'Your result is confirmed' : 'My result looks right'}
        </button>
      )}
      {me.isHost && !closed && (
        <div className="session-host-controls">
          {!review ? (
            <button
              className="sheet-primary"
              disabled={pending || !between}
              onClick={() => send({ type: 'begin-review' })}
            >
              Review and end the night <ChevronRight size={18} />
            </button>
          ) : (
            <>
              <p className="sheet-note">
                {players.length - missing.length} of {players.length} players confirmed.
              </p>
              {missing.length > 0 && (
                <details className="summary-details">
                  <summary>A player cannot confirm?</summary>
                  <label className="field">
                    <span>Explain why you are closing without them</span>
                    <textarea
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      maxLength={200}
                      placeholder="e.g. Maya left early and confirmed in person."
                    />
                  </label>
                </details>
              )}
              <button
                className="sheet-primary"
                disabled={pending || (missing.length > 0 && reason.trim().length < 8)}
                onClick={() => send({ type: 'end-session', ...(missing.length ? { reason } : {}) })}
              >
                Close session and record cash-outs
              </button>
              <button
                className="secondary-button"
                disabled={pending}
                onClick={() => send({ type: 'cancel-review' })}
              >
                <RefreshCw size={17} /> Resume playing
              </button>
            </>
          )}
        </div>
      )}
      {closed && (
        <>
          <button className="sheet-primary" onClick={copy}>
            <Copy size={18} /> {copied ? 'Summary copied' : 'Copy session summary'}
          </button>
          {copyError && <p role="alert">{copyError}</p>}
          <details className="summary-details">
            <summary>View shareable summary</summary>
            <pre>{summary}</pre>
          </details>
        </>
      )}
    </div>
  )
}
