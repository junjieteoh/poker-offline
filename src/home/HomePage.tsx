import { useState, type FormEvent } from 'react'
import { ChevronDown, ChevronRight, Layers, Share2, Users } from 'lucide-react'
import { motion } from 'motion/react'
import { formatChips } from '../../shared/format'
import type { SessionResponse } from '../../shared/types'
import { api } from '../browser/api'
import { navigate } from '../browser/navigation'
import { loadSession, saveSession } from '../browser/session'
import { Brand } from '../components/Brand'
import { Field, NumberInput, PrimaryButton, InlineError } from '../components/form'

export function HomePage() {
  const [mode, setMode] = useState<'create' | 'join'>('create')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [hostName, setHostName] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(() => !window.matchMedia('(max-width: 700px)').matches)
  const [defaults] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('poker-offline:settings') ?? 'null') as {
        smallBlind: number
        bigBlind: number
        buyIn: number
      } | null
    } catch {
      return null
    }
  })
  const [recent] = useState(() => {
    try {
      const code = localStorage.getItem('poker-offline:last-room')
      return code && loadSession(code) ? code : null
    } catch {
      return null
    }
  })
  const [smallBlind, setSmallBlind] = useState(defaults?.smallBlind ?? 5)
  const [bigBlind, setBigBlind] = useState(defaults?.bigBlind ?? 10)
  const [buyIn, setBuyIn] = useState(defaults?.buyIn ?? 1000)
  const [joinName, setJoinName] = useState('')
  const [joinCode, setJoinCode] = useState('')

  const createRoom = async (event: FormEvent) => {
    event.preventDefault()
    if (!hostName.trim()) return setError('Enter your nickname.')
    if (
      !Number.isSafeInteger(smallBlind) ||
      !Number.isSafeInteger(bigBlind) ||
      smallBlind <= 0 ||
      bigBlind < smallBlind
    )
      return setError('Big blind must be at least the small blind.')
    if (!Number.isSafeInteger(buyIn) || buyIn < bigBlind * 10)
      return setError('Starting stack must be at least 10 big blinds.')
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
    setLoading(true)
    setError('')
    try {
      const existing = loadSession(code)
      const result =
        existing ??
        (await api<SessionResponse>(`/api/rooms/${code}/join`, {
          method: 'POST',
          body: JSON.stringify({ name: joinName.trim() }),
        }))
      saveSession(result)
      navigate(`/room/${code}`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not join the room.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="home-shell">
      <nav className="home-nav">
        <Brand />
        {recent && (
          <button className="recent-room" onClick={() => navigate(`/room/${recent}`)}>
            Return to {recent} <ChevronRight size={16} />
          </button>
        )}
      </nav>
      <section className="hero">
        <div className="hero__copy">
          <h1>
            Good friends.
            <br />
            Real cards.
            <br />
            <em>Great poker.</em>
          </h1>
          <p>
            Keep the cards on the table.
            <br />
            We’ll take care of the chips.
          </p>
          <ol className="how-it-works">
            <li>
              <span>1</span>
              <Users size={22} />
              <strong>Create a table</strong>
            </li>
            <li>
              <span>2</span>
              <Share2 size={22} />
              <strong>Invite your friends</strong>
            </li>
            <li>
              <span>3</span>
              <Layers size={22} />
              <strong>Deal and play</strong>
            </li>
          </ol>
        </div>

        <motion.section className="setup-card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
          <h2 className="setup-title">Your table. Your rules.</h2>
          <div className="segmented" aria-label="Room action">
            <button
              aria-pressed={mode === 'create'}
              className={mode === 'create' ? 'active' : ''}
              onClick={() => {
                setMode('create')
                setError('')
              }}
            >
              Create a table
            </button>
            <button
              aria-pressed={mode === 'join'}
              className={mode === 'join' ? 'active' : ''}
              onClick={() => {
                setMode('join')
                setError('')
              }}
            >
              Join a table
            </button>
          </div>

          {mode === 'create' ? (
            <form onSubmit={createRoom} onInvalidCapture={() => setSettingsOpen(true)} className="setup-form">
              <Field label="Your nickname">
                <input
                  required
                  autoComplete="nickname"
                  enterKeyHint="go"
                  value={hostName}
                  onChange={(event) => setHostName(event.target.value)}
                  placeholder="e.g. Ace"
                  maxLength={20}
                />
              </Field>
              <details
                className="setup-settings"
                open={settingsOpen}
                onToggle={(event) => setSettingsOpen(event.currentTarget.open)}
              >
                <summary>
                  <span>
                    <strong>Table settings</strong>
                    <small>
                      Blinds {formatChips(smallBlind)} / {formatChips(bigBlind)} · Stack {formatChips(buyIn)}
                    </small>
                  </span>
                  <ChevronDown size={20} />
                </summary>
                <div className="setup-settings__fields">
                  <div className="field-row">
                    <Field label="Small blind">
                      <NumberInput value={smallBlind} onChange={setSmallBlind} />
                    </Field>
                    <Field label="Big blind">
                      <NumberInput value={bigBlind} onChange={setBigBlind} />
                    </Field>
                  </div>
                  <Field label="Starting stack">
                    <NumberInput value={buyIn} onChange={setBuyIn} large />
                    <span className="field-hint">Virtual chips for each player.</span>
                  </Field>
                </div>
              </details>
              <div className="stack-summary">
                <Layers size={19} />
                <span>
                  {bigBlind > 0
                    ? `${Math.floor(buyIn / bigBlind)} big blinds per player`
                    : 'Set your blinds to get started'}
                </span>
              </div>
              {error && <InlineError>{error}</InlineError>}
              <PrimaryButton loading={loading}>
                Create private table <ChevronRight size={19} />
              </PrimaryButton>
              <p className="form-footnote">No download. No signup. Internet required.</p>
            </form>
          ) : (
            <form onSubmit={joinRoom} className="setup-form">
              <Field label="Your nickname">
                <input
                  required
                  autoComplete="nickname"
                  value={joinName}
                  onChange={(event) => setJoinName(event.target.value)}
                  placeholder="e.g. Maya"
                  maxLength={20}
                />
              </Field>
              <Field label="Room code">
                <input
                  required
                  className="room-code-input"
                  autoCapitalize="characters"
                  value={joinCode}
                  onChange={(event) =>
                    setJoinCode(
                      event.target.value
                        .replace(/[^a-z0-9]/gi, '')
                        .toUpperCase()
                        .slice(0, 6),
                    )
                  }
                  autoComplete="off"
                  enterKeyHint="go"
                  spellCheck={false}
                  placeholder="A7K9Q2"
                  minLength={6}
                  maxLength={6}
                />
              </Field>
              {error && <InlineError>{error}</InlineError>}
              <PrimaryButton loading={loading}>
                Join the table <ChevronRight size={19} />
              </PrimaryButton>
            </form>
          )}
        </motion.section>
      </section>
      <footer className="home-footer">Physical cards. Virtual chips. All together.</footer>
    </main>
  )
}
