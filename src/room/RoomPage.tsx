import { useState, type FormEvent } from 'react'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import type { RoomSession, SessionResponse } from '../../shared/types'
import { api } from '../browser/api'
import { sessionKey, loadSession, saveSession } from '../browser/session'
import { Brand } from '../components/Brand'
import { Field, PrimaryButton, InlineError } from '../components/form'
import { LiveRoom } from './LiveRoom'

export function RoomPage({ code, onExit }: { code: string; onExit: () => void }) {
  const [session, setSession] = useState<RoomSession | null>(() => loadSession(code))
  const [joinName, setJoinName] = useState(
    () => sessionStorage.getItem(`poker-offline:join-name:${code}`) ?? '',
  )
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')

  const join = async (event: FormEvent) => {
    event.preventDefault()
    setJoining(true)
    setError('')
    try {
      const result = await api<SessionResponse>(`/api/rooms/${code}/join`, {
        method: 'POST',
        body: JSON.stringify({ name: joinName }),
      })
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
        <button className="back-button" onClick={onExit}>
          <ArrowLeft size={18} /> Home
        </button>
        <section className="join-card">
          <Brand />
          <div className="room-pill">Room {code}</div>
          <h1>Pull up a seat</h1>
          <p>Choose a nickname. No account needed.</p>
          <form onSubmit={join} className="setup-form">
            <Field label="Your nickname">
              <input
                required
                autoComplete="nickname"
                enterKeyHint="go"
                value={joinName}
                onChange={(event) => setJoinName(event.target.value)}
                placeholder="e.g. Maya"
                maxLength={20}
              />
            </Field>
            {error && <InlineError>{error}</InlineError>}
            <PrimaryButton loading={joining}>
              Enter room <ChevronRight size={19} />
            </PrimaryButton>
          </form>
        </section>
      </main>
    )
  }

  return (
    <LiveRoom
      session={session}
      onInvalidSession={() => {
        localStorage.removeItem(sessionKey(code))
        setSession(null)
      }}
      onExit={onExit}
    />
  )
}
