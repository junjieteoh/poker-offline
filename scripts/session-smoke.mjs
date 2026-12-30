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
  for (let i = 0; i < 150; i++) {
    if (fn()) return
    await pause(20)
  }
  throw new Error('Timed out waiting for server state')
}
async function send(client, command, options = {}) {
  await pause(40)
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
    await post('/api/rooms', { hostName: 'Release host', smallBlind: 5, bigBlind: 10, defaultBuyIn: 1000 }),
  )
  const guest = await connect(
    await post(`/api/rooms/${host.session.roomCode}/join`, { name: 'Release guest' }),
  )
  await send(guest, { type: 'take-seat', seat: 1 })
  await send(host, { type: 'new-hand' })
  await send(host, { type: 'cards-dealt' })
  await pause(60)
  const actor = host.state.hand.actorPlayerId === host.session.playerId ? host : guest
  const applied = await send(actor, { type: 'call' })
  const originalSequence = applied.state.sequence
  // Simulate lost acknowledgement: reconnect, then retransmit identical command.
  actor.socket.close()
  await pause(100)
  const restored = await connect(actor.session)
  const retried = await send(restored, applied.message.command, {
    id: applied.message.commandId,
    sequence: applied.message.expectedSequence,
  })
  assert.equal(retried.state.sequence, originalSequence, 'Retry must not apply twice')
  assert.equal(retried.state.players.length, 2, 'Reconnect must restore the existing player')
  const currentHost = actor === host ? restored : host
  const currentGuest = actor === guest ? restored : guest
  // Another client cannot replay or undo someone else's action by guessing its ID.
  await send(
    currentGuest,
    { type: 'host-rewind', reason: 'Attempt from a non-host player.' },
    { error: true },
  )
  await send(currentHost, { type: 'host-rewind', reason: 'The table agreed to reverse the test call.' })
  assert.equal(currentHost.state.hand.actorPlayerId, actor.session.playerId)
  const foldingActor = actor === host ? currentHost : currentGuest
  await send(foldingActor, { type: 'fold' })
  await send(currentHost, { type: 'pause' })
  await send(currentHost, { type: 'transfer-host', playerId: currentGuest.session.playerId })
  await send(currentGuest, { type: 'resume' })
  await send(currentHost, { type: 'begin-review' }, { error: true })
  await send(currentGuest, { type: 'begin-review' })
  await send(currentHost, { type: 'confirm-result' })
  await send(currentGuest, { type: 'confirm-result' })
  await send(currentGuest, {
    type: 'correct-chips',
    fromPlayerId: currentGuest.session.playerId,
    toPlayerId: currentHost.session.playerId,
    amount: 5,
    reason: 'Correct the agreed five-chip test adjustment.',
  })
  assert.equal(currentGuest.state.review.confirmedPlayerIds.length, 0)
  await send(currentGuest, { type: 'end-session' }, { error: true })
  await send(currentHost, { type: 'confirm-result' })
  await send(currentGuest, { type: 'confirm-result' })
  await send(currentGuest, { type: 'end-session' })
  assert.equal(currentGuest.state.phase, 'closed')
  assert.equal(
    currentGuest.state.players.reduce((sum, p) => sum + p.cashOut + p.stack - p.buyIn, 0),
    0,
  )
  await send(currentGuest, { type: 'new-hand' }, { error: true })
  console.log(
    'Release smoke passed: reconnect replay, deduplication, host authorization, correction, transfer, review, confirmation, closeout, chip conservation.',
  )
} finally {
  clients.forEach((client) => client.socket.close())
}
