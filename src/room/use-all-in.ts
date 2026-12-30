import { useEffect, useRef, useState } from 'react'
import { renderChips } from './chip-sound'
import type { HandAction, RoomState } from '../../shared/types'

const preference = 'poker-offline:chip-sound'

// Only an append to a live hand counts. A refund can follow the shove
// in the same update. Undo, hydration and repeat snapshots are silent.
export function newShove(before: RoomState | null, after: RoomState | null) {
  const hand = after?.hand
  if (
    !before?.hand ||
    !after ||
    !hand ||
    before.hand.id !== hand.id ||
    after.sequence !== before.sequence + 1
  )
    return
  return hand.actions.slice(before.hand.actions.length).find((action) => action.type === 'all-in')
}

export function useAllIn(state: RoomState | null, connected: boolean, playerId: string) {
  const [enabled, setEnabled] = useState(() => {
    try {
      return localStorage.getItem(preference) !== 'off'
    } catch {
      return true
    }
  })
  const [shove, setShove] = useState<HandAction>()
  const previous = useRef<RoomState | null>(null)
  const audio = useRef<AudioContext | null>(null)
  const clip = useRef<AudioBuffer | null>(null)
  const playing = useRef<{ id: string; source: AudioBufferSourceNode } | null>(null)
  const toggle = () => {
    if (enabled) playing.current?.source.stop()
    setEnabled(!enabled)
    try {
      localStorage.setItem(preference, enabled ? 'off' : 'on')
    } catch {
      /* tab only */
    }
  }
  // Unlock on the tap. Wait for server confirmation before making noise.
  const prepare = () => {
    if (!enabled) return
    try {
      audio.current ??= new AudioContext()
      const context = audio.current
      void context.resume().catch(() => {})
      if (!clip.current) {
        const samples = renderChips(context.sampleRate)
        const buffer = context.createBuffer(1, samples.length, context.sampleRate)
        buffer.getChannelData(0).set(samples)
        clip.current = buffer
      }
    } catch {
      /* audio is optional */
    }
  }
  useEffect(() => {
    const current = connected ? state : null
    const action = newShove(previous.current, current)
    previous.current = current
    // Stop an unplayed or ongoing sound on undo, disconnect or hand change.
    const sound = playing.current
    if (sound && !current?.hand?.actions.some((item) => item.id === sound.id)) {
      sound.source.stop()
      playing.current = null
    }
    if (!action || document.hidden) return
    setShove(action)
    const context = audio.current
    if (enabled && action.playerId === playerId && context && clip.current) {
      try {
        const source = context.createBufferSource()
        source.buffer = clip.current
        source.connect(context.destination)
        source.start()
        playing.current = { id: action.id, source }
      } catch {
        /* a device interruption must not interfere with betting */
      }
    }
  }, [connected, state, playerId, enabled])
  useEffect(() => {
    if (!shove) return
    // Clear only this one: another all-in can arrive just as the timer ends.
    const timer = window.setTimeout(
      () => setShove((current) => (current === shove ? undefined : current)),
      1550,
    )
    return () => window.clearTimeout(timer)
  }, [shove])
  useEffect(() => {
    const silence = () => {
      if (document.hidden) playing.current?.source.stop()
    }
    document.addEventListener('visibilitychange', silence)
    return () => {
      document.removeEventListener('visibilitychange', silence)
      void audio.current?.close()
    }
  }, [])
  return {
    enabled,
    toggle,
    prepare,
    shove: connected && state?.hand?.actions.some((a) => a.id === shove?.id) ? shove : undefined,
  }
}
