import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClientCommandMessage, GameCommand } from '../../shared/protocol'
import type { RoomSession, RoomState, ServerMessage } from '../../shared/types'

/** Sends one action. Returns false when nothing was sent. */
export type Send = (command: GameCommand) => boolean
export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'offline'

export function useRoomConnection(session: RoomSession, onInvalidSession: () => void) {
  const [state, setState] = useState<RoomState | null>(null)
  const [connection, setConnection] = useState<ConnectionState>('connecting')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const stateRef = useRef<RoomState | null>(null)
  const socketRef = useRef<WebSocket | null>(null)
  const pendingRef = useRef<ClientCommandMessage | null>(null)
  const invalidRef = useRef(onInvalidSession)
  invalidRef.current = onInvalidSession
  const key = `poker-offline:outbox:${session.roomCode}:${session.playerId}`

  const clearPending = useCallback(() => {
    pendingRef.current = null
    setPending(false)
    try {
      localStorage.removeItem(key)
    } catch {
      /* in-memory session remains usable */
    }
  }, [key])

  useEffect(() => {
    let disposed = false
    let connecting = false
    let retries = 0
    let lastMessage = Date.now()
    let reconnect: ReturnType<typeof setTimeout> | undefined
    let opening: ReturnType<typeof setTimeout> | undefined
    const restored = (() => {
      try {
        return JSON.parse(localStorage.getItem(key) ?? 'null') as ClientCommandMessage | null
      } catch {
        return null
      }
    })()
    pendingRef.current = restored
    setPending(Boolean(restored))
    const update = (next: RoomState) => {
      stateRef.current = next
      setState(next)
    }
    const schedule = () => {
      if (disposed) return
      clearTimeout(reconnect)
      setConnection(navigator.onLine ? 'reconnecting' : 'offline')
      reconnect = setTimeout(connect, Math.min(8000, 500 * 2 ** retries++))
    }
    const transmitPending = () => {
      if (pendingRef.current && socketRef.current?.readyState === WebSocket.OPEN) {
        try {
          socketRef.current.send(JSON.stringify(pendingRef.current))
        } catch {
          socketRef.current.close()
        }
      }
    }
    const connect = async () => {
      if (disposed || connecting || socketRef.current?.readyState === WebSocket.OPEN) return
      connecting = true
      setConnection(retries ? 'reconnecting' : 'connecting')
      try {
        const response = await fetch(`/api/rooms/${session.roomCode}/snapshot`, {
          headers: { authorization: `Bearer ${session.token}` },
          signal: AbortSignal.timeout(8000),
        })
        if (disposed) return
        if (response.status === 401 || response.status === 404 || response.status === 410) {
          clearPending()
          invalidRef.current()
          return
        }
        if (!response.ok) throw new Error('The table is temporarily unavailable. Reconnecting…')
        const snapshot = (await response.json()) as { state: RoomState }
        if (disposed) return
        if (!stateRef.current || snapshot.state.sequence >= stateRef.current.sequence) update(snapshot.state)
        const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
        const socket = new WebSocket(`${protocol}//${location.host}/api/rooms/${session.roomCode}/ws`, [
          'poker-offline',
          session.token,
        ])
        socketRef.current = socket
        opening = setTimeout(() => socket.close(), 8000)
        socket.onopen = () => {
          if (disposed) return socket.close()
          clearTimeout(opening)
          retries = 0
          lastMessage = Date.now()
          setConnection('connected')
          transmitPending()
        }
        socket.onmessage = (event) => {
          if (disposed || socketRef.current !== socket) return
          lastMessage = Date.now()
          let message: ServerMessage
          try {
            message = JSON.parse(event.data) as ServerMessage
          } catch {
            return socket.close()
          }
          if (message.type === 'pong') return
          if (message.type === 'snapshot') {
            if (!stateRef.current || message.state.sequence >= stateRef.current.sequence)
              update(message.state)
            if (message.ackCommandId && message.ackCommandId === pendingRef.current?.commandId) {
              clearPending()
              setNotice('Action confirmed')
              setError('')
            }
          } else {
            if (message.state && (!stateRef.current || message.state.sequence >= stateRef.current.sequence))
              update(message.state)
            if (message.commandId === pendingRef.current?.commandId) clearPending()
            setError(`${message.commandId ? 'Action not recorded. ' : ''}${message.message}`)
          }
        }
        socket.onclose = () => {
          clearTimeout(opening)
          if (disposed || socketRef.current !== socket) return
          socketRef.current = null
          schedule()
        }
        socket.onerror = () => socket.close()
      } catch (caught) {
        if (!disposed) {
          setError(caught instanceof Error ? caught.message : 'Reconnecting…')
          schedule()
        }
      } finally {
        connecting = false
      }
    }
    const foreground = () => {
      if (document.visibilityState === 'hidden') return
      const socket = socketRef.current
      if (socket?.readyState === WebSocket.OPEN && Date.now() - lastMessage > 25000) socket.close()
      else if (!socket || socket.readyState === WebSocket.CLOSED) {
        clearTimeout(reconnect)
        void connect()
      } else if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' }))
    }
    const offline = () => {
      setConnection('offline')
      socketRef.current?.close()
    }
    const heartbeat = setInterval(() => {
      const socket = socketRef.current
      if (!socket || socket.readyState !== WebSocket.OPEN) return
      if (Date.now() - lastMessage > 25000) {
        socket.close()
        return
      }
      try {
        socket.send(JSON.stringify({ type: 'ping' }))
        transmitPending()
      } catch {
        socket.close()
      }
    }, 5000)
    window.addEventListener('online', foreground)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', foreground)
    void connect()
    return () => {
      disposed = true
      clearTimeout(reconnect)
      clearTimeout(opening)
      clearInterval(heartbeat)
      window.removeEventListener('online', foreground)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', foreground)
      socketRef.current?.close()
      socketRef.current = null
    }
  }, [session, key, clearPending])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 2500)
    return () => clearTimeout(timer)
  }, [notice])

  const send = useCallback<Send>(
    (command) => {
      const socket = socketRef.current
      const current = stateRef.current
      if (!socket || socket.readyState !== WebSocket.OPEN || !current) {
        setError('Reconnect before taking an action. Nothing was sent.')
        return false
      }
      if (pendingRef.current) return false
      const message: ClientCommandMessage = {
        type: 'command',
        commandId: crypto.randomUUID(),
        expectedSequence: current.sequence,
        command,
      }
      pendingRef.current = message
      try {
        localStorage.setItem(key, JSON.stringify(message))
      } catch {
        /* retry survives this tab's connection loss */
      }
      setPending(true)
      setError('')
      setNotice('')
      try {
        socket.send(JSON.stringify(message))
      } catch {
        socket.close()
      }
      return true
    },
    [key],
  )
  return { state, connection, pending, notice, error, clearError: () => setError(''), send }
}
