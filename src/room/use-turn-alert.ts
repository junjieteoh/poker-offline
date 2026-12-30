import { useEffect, useRef, useState } from 'react'
import type { RoomState } from '../../shared/types'

export function useTurnAlert(state: RoomState | null, playerId: string) {
  const [enabled, setEnabled] = useState(false)
  const audio = useRef<AudioContext | null>(null)
  const lastTurn = useRef<string | null>(null)
  const yourTurn =
    state?.hand?.actorPlayerId === playerId && ['preflop', 'flop', 'turn', 'river'].includes(state.phase)
  const chirp = () => {
    const context = audio.current
    if (!context || context.state !== 'running') return
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.frequency.value = 660
    gain.gain.setValueAtTime(0.06, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.2)
    oscillator.start()
    oscillator.stop(context.currentTime + 0.2)
  }
  const toggle = async () => {
    if (enabled) {
      setEnabled(false)
      return
    }
    try {
      audio.current ??= new AudioContext()
      await audio.current.resume()
      setEnabled(true)
      chirp()
    } catch {
      setEnabled(false)
    }
  }
  useEffect(() => {
    document.title = yourTurn ? 'Your turn · Poker Offline' : 'Poker Offline'
    const turn = yourTurn ? `${state?.hand?.id}:${state?.sequence}` : null
    if (turn && !lastTurn.current && enabled) {
      chirp()
      if (document.visibilityState === 'visible') navigator.vibrate?.([80, 40, 80])
    }
    lastTurn.current = turn
    return () => {
      document.title = 'Poker Offline'
    }
  }, [yourTurn, state?.hand?.id, state?.sequence, enabled])
  useEffect(
    () => () => {
      void audio.current?.close()
    },
    [],
  )
  return { enabled, toggle, yourTurn }
}
