import type { RoomSession } from '../../shared/types'

export const sessionKey = (code: string) => `poker-offline:session:${code}`

export const loadSession = (code: string): RoomSession | null => {
  try {
    const raw = localStorage.getItem(sessionKey(code))
    return raw ? (JSON.parse(raw) as RoomSession) : null
  } catch {
    return null
  }
}

export const saveSession = ({ roomCode, playerId, token }: RoomSession) => {
  const session = { roomCode, playerId, token }
  localStorage.setItem(sessionKey(session.roomCode), JSON.stringify(session))
  localStorage.setItem('poker-offline:last-room', session.roomCode)
}
