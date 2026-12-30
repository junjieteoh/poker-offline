import { useEffect, useState } from 'react'
import { roomFromPath, navigate } from './browser/navigation'
import { HomePage } from './home/HomePage'
import { RoomPage } from './room/RoomPage'

function App() {
  const [roomCode, setRoomCode] = useState(roomFromPath)

  useEffect(() => {
    const onLocation = () => setRoomCode(roomFromPath())
    window.addEventListener('popstate', onLocation)
    return () => window.removeEventListener('popstate', onLocation)
  }, [])

  return roomCode ? <RoomPage key={roomCode} code={roomCode} onExit={() => navigate('/')} /> : <HomePage />
}

export default App
