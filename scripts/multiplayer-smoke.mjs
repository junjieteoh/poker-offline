const base = process.env.POKER_SMOKE_URL ?? 'http://127.0.0.1:5173'

const request = async (path, body) => {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const value = await response.json()
  if (!response.ok) throw new Error(value.error ?? `HTTP ${response.status}`)
  return value
}

const createSocket = (session) =>
  new Promise((resolve, reject) => {
    const url = new URL(base)
    const socket = new WebSocket(
      `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}/api/rooms/${session.roomCode}/ws`,
      ['poker-offline', session.token],
    )
    const client = { socket, state: null, waiters: [], ready: false }
    const timeout = setTimeout(() => reject(new Error('WebSocket connection timed out')), 5000)
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.type === 'error') {
        for (const waiter of client.waiters.splice(0)) waiter.reject(new Error(message.message))
        return
      }
      client.state = message.state
      for (const waiter of client.waiters.splice(0)) waiter.resolve(message.state)
      if (message.state && !client.ready) {
        client.ready = true
        clearTimeout(timeout)
        resolve(client)
      }
    })
    socket.addEventListener('error', () => reject(new Error('WebSocket connection failed')))
  })

const send = (client, command) =>
  new Promise((resolve, reject) => {
    const commandId = crypto.randomUUID()
    const timer = setTimeout(() => reject(new Error(`Command ${command.type} timed out`)), 5000)
    client.waiters.push({
      resolve: (state) => {
        clearTimeout(timer)
        resolve(state)
      },
      reject: (error) => {
        clearTimeout(timer)
        reject(error)
      },
    })
    client.socket.send(
      JSON.stringify({ type: 'command', commandId, expectedSequence: client.state.sequence, command }),
    )
  })

const hostSession = await request('/api/rooms', {
  hostName: 'Smoke Host',
  smallBlind: 5,
  bigBlind: 10,
  defaultBuyIn: 1000,
})
const guestSession = await request(`/api/rooms/${hostSession.roomCode}/join`, { name: 'Smoke Guest' })
const [host, guest] = await Promise.all([createSocket(hostSession), createSocket(guestSession)])

await send(guest, { type: 'take-seat', seat: 1 })
await new Promise((resolve) => setTimeout(resolve, 30))
await send(host, { type: 'new-hand' })
await new Promise((resolve) => setTimeout(resolve, 30))
await send(host, { type: 'cards-dealt' })
await new Promise((resolve) => setTimeout(resolve, 30))

const actorId = host.state.hand.actorPlayerId
const actor = actorId === hostSession.playerId ? host : guest
const firstCompletion = await send(actor, { type: 'fold' })
if (firstCompletion.phase !== 'hand-complete')
  throw new Error(`Expected completed hand, received ${firstCompletion.phase}`)
const restored = await send(actor, { type: 'undo-last-action' })
if (restored.phase !== 'preflop') throw new Error(`Undo did not restore preflop action: ${restored.phase}`)
const completed = await send(actor, { type: 'fold' })
const totalStacks = completed.players.reduce((sum, player) => sum + player.stack, 0)
const totalBuyIns = completed.players.reduce((sum, player) => sum + player.buyIn, 0)

if (completed.phase !== 'hand-complete')
  throw new Error(`Expected completed hand after replay, received ${completed.phase}`)
if (totalStacks !== totalBuyIns)
  throw new Error(`Chip conservation failed: ${totalStacks} !== ${totalBuyIns}`)
if (completed.players.length !== 2) throw new Error('Both players were not synchronized into the room')

host.socket.close()
guest.socket.close()
console.log(`Multiplayer smoke passed in room ${hostSession.roomCode} at sequence ${completed.sequence}.`)
