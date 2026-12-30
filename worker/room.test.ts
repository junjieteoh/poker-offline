import { env, exports } from 'cloudflare:workers'
import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { afterEach, expect, it, vi } from 'vitest'
import type { GameCommand } from '../shared/protocol'
import type { RoomState, ServerMessage, SessionResponse } from '../shared/types'
import { MAX_REQUEST_BYTES } from './http'
import { MAX_MESSAGE_BYTES, ROOM_LIFETIME_MS } from './room'

const SITE = 'https://poker.example'
const SETUP = { hostName: 'Host', smallBlind: 5, bigBlind: 10, defaultBuyIn: 1000 }

let visitors = 0
/** Each test calls from its own IP address, because the request limits count per address. */
function visitor() {
  const ip = `192.0.2.${++visitors}`
  return (path: string, init: RequestInit = {}) =>
    exports.default.fetch(`${SITE}${path}`, {
      ...init,
      headers: { 'cf-connecting-ip': ip, ...(init.headers as Record<string, string>) },
    })
}

const post = (body: BodyInit, type = 'application/json') => ({
  method: 'POST',
  headers: { 'content-type': type },
  body,
})

class Phone {
  messages: ServerMessage[] = []
  closed: number | undefined
  constructor(readonly socket: WebSocket) {
    socket.addEventListener('message', ({ data }) => {
      this.messages.push(JSON.parse(data as string))
    })
    socket.addEventListener('close', ({ code }) => {
      this.closed = code
    })
    socket.accept()
  }
  get state() {
    return this.messages.findLast((m) => m.type === 'snapshot')!.state
  }
  async send(command: GameCommand, options: { id?: string; sequence?: number } = {}) {
    const commandId = options.id ?? crypto.randomUUID()
    const seen = this.messages.length
    this.socket.send(
      JSON.stringify({
        type: 'command',
        commandId,
        expectedSequence: options.sequence ?? this.state.sequence,
        command,
      }),
    )
    return vi.waitFor(() => {
      const reply = this.messages
        .slice(seen)
        .find(
          (m) => (m.type === 'snapshot' ? m.ackCommandId : m.type === 'error' && m.commandId) === commandId,
        )
      if (!reply) throw new Error('No reply yet')
      return reply
    })
  }
}

async function openTable() {
  const call = visitor()
  const host: SessionResponse = await (await call('/api/rooms', post(JSON.stringify(SETUP)))).json()
  const room = `/api/rooms/${host.roomCode}`
  const join = (name: string) => call(`${room}/join`, post(JSON.stringify({ name })))
  const connect = async ({ token }: { token: string }) => {
    const { webSocket } = await call(`${room}/ws`, {
      headers: { upgrade: 'websocket', 'sec-websocket-protocol': `poker-offline, ${token}` },
    })
    const phone = new Phone(webSocket!)
    await vi.waitFor(() => expect(phone.messages).not.toHaveLength(0))
    return phone
  }
  const guest: SessionResponse = await (await join('Guest')).json()
  const [hostPhone, guestPhone] = [await connect(host), await connect(guest)]
  await guestPhone.send({ type: 'take-seat', seat: 1 })
  await vi.waitFor(() => expect(hostPhone.state.players[1].seat).toBe(1))
  const stub = env.POKER_ROOMS.getByName(host.roomCode)
  const saved = () =>
    runInDurableObject(stub, (_, { storage }) => storage.kv.get<{ state: RoomState }>('record')?.state)
  return { call, room, join, connect, stub, saved, host, guest, hostPhone, guestPhone }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('saves an action before confirming it, and changes nothing when the save fails', async () => {
  const { stub, saved, hostPhone } = await openTable()
  const before = await saved()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  await runInDurableObject(stub, (_, { storage }) => {
    vi.spyOn(Object.getPrototypeOf(storage.kv), 'put').mockImplementationOnce(() => {
      throw new Error('Disk failure')
    })
  })
  expect(await hostPhone.send({ type: 'new-hand' })).toMatchObject({ type: 'error', state: before })
  expect(await saved()).toEqual(before)
  expect(log).toHaveBeenCalledWith('Command failed', 'Error')
  expect(await hostPhone.send({ type: 'new-hand' })).toMatchObject({ type: 'snapshot' })
  expect(await saved()).toEqual(hostPhone.state)
})

it('applies a repeated command once, even after the server restarts', async () => {
  const { stub, hostPhone } = await openTable()
  const { sequence } = hostPhone.state
  const id = crypto.randomUUID()
  await hostPhone.send({ type: 'new-hand' }, { id, sequence })
  await evictDurableObject(stub)
  expect(await hostPhone.send({ type: 'new-hand' }, { id, sequence })).toMatchObject({ type: 'snapshot' })
  expect(hostPhone.state).toMatchObject({ sequence: sequence + 1, hand: { number: 1 } })
})

it('accepts one of two actions sent at the same moment', async () => {
  const { hostPhone, guestPhone } = await openTable()
  const { sequence } = hostPhone.state
  const replies = await Promise.all([
    hostPhone.send({ type: 'new-hand' }, { sequence }),
    guestPhone.send({ type: 'sit-out-next' }, { sequence }),
  ])
  expect(replies.map((reply) => reply.type).toSorted()).toEqual(['error', 'snapshot'])
  expect(hostPhone.state.sequence).toBe(sequence + 1)
})

it('keeps playing while someone joins over a stalled connection', async () => {
  const { call, room, hostPhone } = await openTable()
  const { readable, writable } = new TransformStream<Uint8Array>()
  const writer = writable.getWriter()
  const joining = call(`${room}/join`, post(readable))
  await writer.write(new TextEncoder().encode('{"name":'))
  expect(await hostPhone.send({ type: 'set-room-lock', locked: false })).toMatchObject({ type: 'snapshot' })
  await writer.write(new TextEncoder().encode('"Maya"}'))
  await writer.close()
  expect((await joining).status).toBe(201)
})

it('locks the table at the first hand, and only the host can open it again', async () => {
  const { join, hostPhone, guestPhone } = await openTable()
  await hostPhone.send({ type: 'new-hand' })
  expect((await join('Uninvited')).status).toBe(400)
  expect(await guestPhone.send({ type: 'set-room-lock', locked: false })).toMatchObject({ type: 'error' })
  await vi.waitFor(() => expect(hostPhone.state.joinsLocked).toBe(true))
  await hostPhone.send({ type: 'set-room-lock', locked: false })
  expect((await join('Late friend')).status).toBe(201)
})

it('only opens for a valid token in a header, and never sends tokens to the table', async () => {
  const { call, room, host } = await openTable()
  const { token } = host
  const withHeader = (authorization: string) => call(`${room}/snapshot`, { headers: { authorization } })
  const accepted = await withHeader(`Bearer ${token}`)
  expect(accepted.status).toBe(200)
  expect(await accepted.text()).not.toContain(token)
  expect((await withHeader(token)).status).toBe(401)
  expect((await withHeader('Bearer wrong')).status).toBe(401)
  expect((await call(`${room}/snapshot?token=${token}`)).status).toBe(401)
  for (const protocol of [token, `other, ${token}`, `poker-offline, ${token}, extra`]) {
    const headers = { upgrade: 'websocket', 'sec-websocket-protocol': protocol }
    expect((await call(`${room}/ws`, { headers })).status).toBe(401)
  }
})

it('names the command it rejects, so that the phone can stop waiting for it', async () => {
  const { hostPhone } = await openTable()
  const { sequence } = hostPhone.state
  expect(await hostPhone.send({ type: 'raise', to: -100 })).toMatchObject({
    type: 'error',
    message: 'Invalid action. Nothing was changed.',
    state: { sequence },
  })
})

it('cuts off a phone that sends too much, and nobody else', async () => {
  const { connect, host, hostPhone, guestPhone } = await openTable()
  for (let i = 0; i < 31; i++) guestPhone.socket.send('{}')
  await vi.waitFor(() => expect(guestPhone.closed).toBe(1008))
  const secondTab = await connect(host)
  secondTab.socket.send('x'.repeat(MAX_MESSAGE_BYTES + 1))
  await vi.waitFor(() => expect(secondTab.closed).toBe(1009))
  await vi.waitFor(() => expect(hostPhone.state.players[1].connected).toBe(false))
  expect(await hostPhone.send({ type: 'set-room-lock', locked: true })).toMatchObject({ type: 'snapshot' })
})

it('brings everyone back with their chips after a restart that drops the connections', async () => {
  const { stub, connect, host, hostPhone } = await openTable()
  await hostPhone.send({ type: 'new-hand' })
  const { hand, players } = hostPhone.state
  await evictDurableObject(stub, { webSockets: 'close' })
  const { state } = await connect(host)
  expect(state.hand).toEqual(hand)
  expect(state.players.map((player) => player.stack)).toEqual(players.map((player) => player.stack))
  expect(state.players[0].connected).toBe(true)
  expect(state.players[1]).toMatchObject({ connected: false, disconnectedAt: expect.any(Number) })
})

it('deletes everything after 30 unused days, but not a room with an open phone', async () => {
  const { stub, saved, hostPhone } = await openTable()
  const { expiresAt } = (await saved())!
  hostPhone.socket.send('{"type":"ping"}')
  await vi.waitFor(() => expect(hostPhone.messages.at(-1)).toEqual({ type: 'pong' }))

  const heartbeatAt = vi.spyOn(Date, 'now')
  heartbeatAt.mockReturnValue(expiresAt! + 1)
  await runInDurableObject(stub, (_, state) => {
    vi.spyOn(Object.getPrototypeOf(state), 'getWebSocketAutoResponseTimestamp').mockReturnValueOnce(
      new Date(expiresAt!),
    )
  })
  await runDurableObjectAlarm(stub)
  expect((await saved())!.expiresAt).toBe(expiresAt! + 1 + ROOM_LIFETIME_MS)

  heartbeatAt.mockReturnValue(expiresAt! + 2 * ROOM_LIFETIME_MS)
  await runDurableObjectAlarm(stub)
  const left = await runInDurableObject(stub, async (_, { storage }) => [
    ...storage.kv.list(),
    await storage.getAlarm(),
  ])
  expect(left).toEqual([null])
  await vi.waitFor(() => expect(hostPhone.closed).toBe(1008))
})

it('opens a room that an earlier version saved', async () => {
  const { stub, saved, connect, host, hostPhone } = await openTable()
  await hostPhone.send({ type: 'new-hand' })
  const { correction, review, joinsLocked, expiresAt, ...old } = (await saved())!
  await runInDurableObject(stub, async (_, { storage }) => {
    const record = storage.kv.get<object>('record')
    await storage.put('record', { ...record, state: { ...old, settings: { ...old.settings, ante: 0 } } })
  })
  await evictDurableObject(stub, { webSockets: 'close' })
  const phone = await connect(host)
  expect(phone.state).toMatchObject({ correction: null, review: null, joinsLocked: true })
  expect(phone.state.expiresAt).toBeGreaterThan(Date.now())
  expect(await phone.send({ type: 'cards-dealt' })).toMatchObject({ type: 'snapshot' })
})

it('explains what is wrong with a request without showing internals', async () => {
  const create = (init: RequestInit) => visitor()('/api/rooms', init)
  expect((await create({ ...post('{}'), headers: { origin: 'https://evil.example' } })).status).toBe(403)
  expect((await create(post(JSON.stringify(SETUP), 'application/jsonp'))).status).toBe(415)
  expect((await create(post(' '.repeat(MAX_REQUEST_BYTES + 1)))).status).toBe(413)
  expect((await create(post('{'))).status).toBe(400)
  const invalid = await create(post('{}'))
  expect(invalid.status).toBe(400)
  expect(await invalid.text()).not.toContain('Zod')
  const badBlinds = await create(post(JSON.stringify({ ...SETUP, smallBlind: 20 })))
  expect(badBlinds.status).toBe(400)
  expect(await badBlinds.json()).toEqual({ error: 'Big blind must be at least the small blind.' })
})

it('limits how many rooms one address can create', async () => {
  const call = visitor()
  const responses = await Promise.all(
    Array.from({ length: 11 }, () => call('/api/rooms', post(JSON.stringify(SETUP)))),
  )
  const refused = responses.filter((response) => response.status === 429)
  expect(refused).toHaveLength(1)
  expect(refused[0].headers.get('retry-after')).toBe('60')
})
