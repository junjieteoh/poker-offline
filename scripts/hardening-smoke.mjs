import assert from 'node:assert/strict'
const base = process.env.POKER_SMOKE_URL ?? 'http://127.0.0.1:5175'
const post = async (path, body) => {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = await response.json()
  assert.ok(response.ok, JSON.stringify(result))
  return result
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const clients = []
async function connect(session) {
  const url = new URL(base)
  const socket = new WebSocket(
    `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}/api/rooms/${session.roomCode}/ws`,
    ['poker-offline', session.token],
  )
  const client = { socket, session, state: null, acks: new Map(), errors: new Map() }
  clients.push(client)
  socket.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.state) client.state = msg.state
    if (msg.ackCommandId) client.acks.set(msg.ackCommandId, msg)
    if (msg.commandId) client.errors.set(msg.commandId, msg)
  })
  await until(() => client.state && socket.readyState === WebSocket.OPEN)
  return client
}
async function until(fn) {
  for (let i = 0; i < 500; i++) {
    if (fn()) return
    await pause(20)
  }
  throw new Error('Timed out waiting for server state')
}
async function send(client, command, options = {}) {
  await pause(100)
  const message = {
    type: 'command',
    commandId: options.id ?? crypto.randomUUID(),
    expectedSequence: options.sequence ?? client.state.sequence,
    command,
  }
  client.acks.delete(message.commandId)
  client.errors.delete(message.commandId)
  client.socket.send(JSON.stringify(message))
  await until(() => client.acks.has(message.commandId) || client.errors.has(message.commandId))
  const error = client.errors.get(message.commandId)
  if (options.error) {
    assert.ok(error, 'Expected rejected command')
    return error
  }
  assert.ok(!error, error?.message)
  return { state: client.state, message }
}
try {
  const host = await connect(
    await post('/api/rooms', {
      hostName: 'Hardening host',
      smallBlind: 10,
      bigBlind: 20,
      defaultBuyIn: 2000,
    }),
  )
  const guests = []
  for (let i = 0; i < 9; i++) {
    const guest = await connect(
      await post(`/api/rooms/${host.session.roomCode}/join`, { name: `Guest ${i + 1}` }),
    )
    await send(guest, { type: 'take-seat', seat: i + 1 })
    guests.push(guest)
  }
  await until(() => clients.every((c) => c.state.players.filter((p) => p.seat !== null).length === 10))
  const seq = host.state.sequence,
    id = crypto.randomUUID()
  const started = await send(host, { type: 'new-hand' }, { id, sequence: seq })
  for (let i = 0; i < 5; i++) await send(host, { type: 'new-hand' }, { id, sequence: seq })
  assert.equal(host.state.sequence, started.state.sequence)
  const locked = await fetch(`${base}/api/rooms/${host.session.roomCode}/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Blocked guest' }),
  })
  assert.equal(locked.status, 400)
  assert.match((await locked.json()).error, /locked/)
  assert.equal(
    (await fetch(`${base}/api/rooms/${host.session.roomCode}/snapshot?token=${host.session.token}`)).status,
    401,
  )
  await send(guests[0], { type: 'set-room-lock', locked: false }, { error: true })
  await send(host, { type: 'cards-dealt' })
  // All 10 players go all-in; each must observe the authoritative actor before sending.
  while (host.state.hand.actorPlayerId) {
    const actor = clients.find((c) => c.session.playerId === host.state.hand.actorPlayerId)
    await until(() => actor.state.sequence === host.state.sequence)
    await send(actor, { type: 'all-in' })
    await until(() => clients.every((c) => c.state.sequence === actor.state.sequence))
  }
  assert.equal(host.state.phase, 'runout')
  await send(host, { type: 'runout-complete' })
  await send(host, {
    type: 'award-pots',
    awards: host.state.hand.pots.map((pot, potIndex) => ({ potIndex, winnerIds: pot.eligiblePlayerIds })),
  })
  assert.equal(
    host.state.players.reduce((sum, p) => sum + p.stack, 0),
    20000,
  )
  // Lose a connection and restore the exact player without joining again.
  const before = guests[0].session
  guests[0].socket.close()
  await pause(200)
  const restored = await connect(before)
  assert.equal(restored.state.players.length, 10)
  assert.equal(restored.state.players.find((p) => p.id === before.playerId).stack, 2000)
  await send(host, { type: 'new-hand' })
  assert.equal(host.state.hand.number, 2)
  const bad = await send(restored, { type: 'raise', to: -1 }, { error: true })
  assert.match(bad.message, /Invalid action/)
  // Heartbeats must still work with the hibernation auto-response enabled.
  let pong = false
  host.socket.addEventListener('message', (e) => {
    if (JSON.parse(e.data).type === 'pong') pong = true
  })
  host.socket.send(JSON.stringify({ type: 'ping' }))
  await until(() => pong)
  console.log(
    'Hardening integration passed: 10 phones, duplicate commands, locked joining, authorization, all-in split, reconnect identity, next hand, invalid command acknowledgement, heartbeat.',
  )
} finally {
  clients.forEach((c) => c.socket.close())
}
