import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import router, { PokerRoom } from './index'
import { MAX_HTTP_BYTES, ROOM_TTL_MS } from './safety'
import type { RoomState, SessionResponse } from '../shared/types'

class FakeSocket {
  readyState = 1
  messages: any[] = []
  attachment: any
  closeCode?: number
  lastHeartbeat?: number
  send(data: string) {
    this.messages.push(JSON.parse(data))
  }
  close(code: number) {
    this.closeCode = code
    this.readyState = 3
  }
  serializeAttachment(value: any) {
    this.attachment = structuredClone(value)
  }
  deserializeAttachment() {
    return structuredClone(this.attachment)
  }
}
function harness() {
  let data = new Map<string, any>(),
    alarm: number | null = null
  let failWrite = false
  let queue = Promise.resolve()
  const sockets: FakeSocket[] = []
  const api = (map: Map<string, any>) => ({
    get: async (key: string) => structuredClone(map.get(key)),
    put: async (key: string, value: any) => {
      if (failWrite) {
        failWrite = false
        throw new Error('Injected disk failure')
      }
      map.set(key, structuredClone(value))
    },
    list: async ({ prefix, end, limit }: any) =>
      new Map(
        [...map]
          .filter(([key]) => key.startsWith(prefix) && key < end)
          .sort()
          .slice(0, limit),
      ),
    delete: async (keys: string[]) => keys.forEach((key) => map.delete(key)),
    setAlarm: async (at: number) => {
      alarm = at
    },
  })
  const storage = {
    get: async (key: string) => api(data).get(key),
    put: async (key: string, value: any) => api(data).put(key, value),
    getAlarm: async () => alarm,
    setAlarm: async (at: number) => {
      alarm = at
    },
    deleteAll: async () => {
      data.clear()
      alarm = null
    },
    transaction: async (fn: any) => {
      const draft = structuredClone(data)
      await fn(api(draft))
      data = draft
    },
  }
  const ctx = {
    storage,
    blockConcurrencyWhile: (fn: any) => {
      const result = queue.then(fn)
      queue = result.catch(() => {})
      return result
    },
    getWebSockets: () => sockets,
    setWebSocketAutoResponse: vi.fn(),
    getWebSocketAutoResponseTimestamp: (ws: FakeSocket) =>
      ws.lastHeartbeat ? new Date(ws.lastHeartbeat) : null,
  }
  let room = new PokerRoom(ctx as unknown as DurableObjectState)
  const request = (path: string, body?: unknown, token?: string) =>
    room.fetch(
      new Request(`https://room.internal/${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const socket = (session: SessionResponse) => {
    const ws = new FakeSocket()
    ws.serializeAttachment({ playerId: session.playerId, token: session.token })
    sockets.push(ws)
    return ws
  }
  const send = async (ws: FakeSocket, command: any, sequence?: number, id = crypto.randomUUID()) => {
    await room.webSocketMessage(
      ws as unknown as WebSocket,
      JSON.stringify({
        type: 'command',
        commandId: id,
        expectedSequence: sequence ?? data.get('record').state.sequence,
        command,
      }),
    )
    return ws.messages.at(-1)
  }
  return {
    request,
    socket,
    send,
    state: () => structuredClone(data.get('record')?.state) as RoomState,
    record: () => data.get('record'),
    keys: () => [...data.keys()],
    room: () => room,
    fail: () => {
      failWrite = true
    },
    restart: () => {
      room = new PokerRoom(ctx as unknown as DurableObjectState)
    },
    alarm: () => alarm,
  }
}
async function seated(h = harness()) {
  const host = (await (
    await h.request('create', {
      code: 'ABC234',
      hostName: 'Host',
      smallBlind: 5,
      bigBlind: 10,
      defaultBuyIn: 1000,
    })
  ).json()) as SessionResponse
  const guest = (await (await h.request('join', { name: 'Guest' })).json()) as SessionResponse
  const a = h.socket(host),
    b = h.socket(guest)
  await h.send(b, { type: 'take-seat', seat: 1 })
  return { h, host, guest, a, b }
}
beforeEach(() => {
  vi.stubGlobal('WebSocket', { OPEN: 1 })
  vi.stubGlobal(
    'WebSocketRequestResponsePair',
    class {
      constructor(
        public request: string,
        public response: string,
      ) {}
    },
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('room transport and persistence failures', () => {
  it('persists before acknowledgement and restores state after a failed write', async () => {
    const { h, a } = await seated()
    const before = h.state()
    h.fail()
    const reply = await h.send(a, { type: 'new-hand' })
    expect(reply.type).toBe('error')
    expect(h.state()).toEqual(before)
    const retry = await h.send(a, { type: 'new-hand' })
    expect(retry.type).toBe('snapshot')
    expect(h.state().phase).toBe('preparing')
  })
  it('handles 100 simultaneous retries once, including after a server restart', async () => {
    const { h, a } = await seated()
    const sequence = h.state().sequence,
      id = crypto.randomUUID()
    await Promise.all(Array.from({ length: 20 }, () => h.send(a, { type: 'new-hand' }, sequence, id)))
    for (let batch = 0; batch < 4; batch++) {
      a.attachment.windowStart = Date.now() - 11000
      h.restart()
      await Promise.all(Array.from({ length: 20 }, () => h.send(a, { type: 'new-hand' }, sequence, id)))
    }
    expect(h.state().sequence).toBe(sequence + 1)
    expect(h.state().hand?.number).toBe(1)
    expect(a.messages.filter((m) => m.ackCommandId === id)).toHaveLength(100)
  })
  it('rejects simultaneous conflicting commands without duplicating blinds', async () => {
    const { h, a } = await seated()
    const sequence = h.state().sequence
    await Promise.all([h.send(a, { type: 'new-hand' }, sequence), h.send(a, { type: 'new-hand' }, sequence)])
    expect(h.state().sequence).toBe(sequence + 1)
    expect(a.messages.at(-1).message).toContain('table changed')
    expect(h.state().players.reduce((n, p) => n + p.stack, 0)).toBe(1985)
  })
  it('locks joins at first hand while preserving authenticated snapshots and host reopening', async () => {
    const { h, host, a, b } = await seated()
    await h.send(a, { type: 'new-hand' })
    expect((await h.request('join', { name: 'Uninvited' })).status).toBe(400)
    expect((await h.request('snapshot', undefined, host.token)).status).toBe(200)
    expect((await h.send(b, { type: 'set-room-lock', locked: false })).type).toBe('error')
    await h.send(a, { type: 'set-room-lock', locked: false })
    expect((await h.request('join', { name: 'Late friend' })).status).toBe(201)
  })
  it('withdraws undo when someone joins, because the table has moved on', async () => {
    const { h, a, b } = await seated()
    await h.send(a, { type: 'new-hand' })
    await h.send(a, { type: 'set-room-lock', locked: false })
    await h.send(a, { type: 'cards-dealt' })
    const actor = h.state().hand!.actorPlayerId === h.state().hostPlayerId ? a : b
    await h.send(actor, { type: 'call' })
    expect(h.state().undo).not.toBeNull()
    await h.request('join', { name: 'Late friend' })
    expect(h.state()).toMatchObject({ undo: null, correction: null })
    expect((await h.send(actor, { type: 'undo-last-action' })).type).toBe('error')
  })
  it('does not expose private tokens in snapshots and rejects query-token authentication', async () => {
    const { h, host } = await seated()
    const response = await h.request('snapshot', undefined, host.token)
    expect(await response.text()).not.toContain(host.token)
    expect((await h.request(`snapshot?token=${host.token}`)).status).toBe(401)
    expect((await h.request('snapshot', undefined, 'invalid')).status).toBe(401)
  })
  it('requires the advertised authentication schemes even for a valid token', async () => {
    const { h, host } = await seated()
    const snapshot = await h.room().fetch(
      new Request('https://room.internal/snapshot', {
        headers: { authorization: host.token },
      }),
    )
    expect(snapshot.status).toBe(401)
    for (const protocol of [host.token, `other, ${host.token}`, `poker-offline, ${host.token}, extra`]) {
      const ws = await h.room().fetch(
        new Request('https://room.internal/ws', {
          headers: { upgrade: 'websocket', 'sec-websocket-protocol': protocol },
        }),
      )
      expect(ws.status).toBe(401)
    }
  })
  it('rejects malformed commands with their ID so a phone can clear its pending action', async () => {
    const { h, a } = await seated()
    const id = crypto.randomUUID(),
      sequence = h.state().sequence
    const reply = await h.send(a, { type: 'raise', to: -100 }, sequence, id)
    expect(reply.commandId).toBe(id)
    expect(reply.type).toBe('error')
    expect(h.state().sequence).toBe(sequence)
  })
  it('closes oversized messages before parsing, without changing game state', async () => {
    const { h, a } = await seated()
    const before = h.state()
    await h.room().webSocketMessage(a as unknown as WebSocket, 'x'.repeat(8193))
    expect(a.closeCode).toBe(1009)
    expect(h.state()).toEqual(before)
  })
  it('closes a flooding player without affecting other players', async () => {
    const { h, a, b } = await seated()
    for (let i = 0; i < 35; i++) await h.send(b, { type: 'pause' })
    expect(b.closeCode).toBe(1008)
    expect((await h.send(a, { type: 'new-hand' })).type).toBe('snapshot')
  })
  it('expires after 30 inactive days and removes records, events, sessions, and alarms', async () => {
    vi.useFakeTimers()
    const { h } = await seated()
    const expiry = h.state().expiresAt!
    vi.setSystemTime(expiry - 1)
    await h.room().alarm()
    expect(h.state()).toBeDefined()
    vi.setSystemTime(expiry)
    await h.room().alarm()
    expect(h.keys()).toEqual([])
    expect(h.alarm()).toBeNull()
  })
  it('starts a full retention window when the last phone disconnects', async () => {
    vi.useFakeTimers()
    const { h, a } = await seated()
    vi.setSystemTime(Date.now() + ROOM_TTL_MS - 1000)
    a.readyState = 3
    await h.room().webSocketClose(a as unknown as WebSocket)
    expect(h.state().expiresAt).toBe(Date.now() + ROOM_TTL_MS)
    expect(h.alarm()).toBe(h.state().expiresAt)
  })
  it('never expires an actively connected phone receiving heartbeats', async () => {
    vi.useFakeTimers()
    const { h, a } = await seated()
    vi.setSystemTime(h.state().expiresAt! + 1)
    a.lastHeartbeat = Date.now()
    await h.room().alarm()
    expect(h.state().expiresAt).toBe(Date.now() + ROOM_TTL_MS)
  })
  it('survives restart with the same stacks and marks missing sockets disconnected', async () => {
    const { h, a, b, host } = await seated()
    await h.send(a, { type: 'new-hand' })
    const before = h.state()
    b.readyState = 3
    h.restart()
    await h.request('snapshot', undefined, host.token)
    expect(h.state().players.map((p) => p.stack)).toEqual(before.players.map((p) => p.stack))
    expect(h.state().players[1].connected).toBe(false)
    expect(h.state().players[1].disconnectedAt).toBeTypeOf('number')
  })
  it('prunes old event history while retaining the current record', async () => {
    const { h, a } = await seated()
    h.record().state.sequence = 2000
    h.restart()
    await h.send(a, { type: 'set-room-lock', locked: true })
    expect(h.keys().filter((k) => k.startsWith('event:'))).toEqual(['event:0000002001'])
    expect(h.state().joinsLocked).toBe(true)
  })
})

describe('edge abuse protection', () => {
  const env = (success = true) =>
    ({
      CREATE_LIMIT: { limit: async () => ({ success }) },
      JOIN_LIMIT: { limit: async () => ({ success }) },
      API_LIMIT: { limit: async () => ({ success }) },
    }) as unknown as Env
  it('rejects cross-origin browser requests', async () => {
    const response = await router.fetch(
      new Request('https://poker.example/api/rooms', {
        method: 'POST',
        headers: { origin: 'https://evil.example' },
      }),
      env(),
    )
    expect(response.status).toBe(403)
  })
  it('returns retry guidance when edge quota is exhausted', async () => {
    const response = await router.fetch(
      new Request('https://poker.example/api/rooms', { method: 'POST' }),
      env(false),
    )
    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('60')
  })
  it('rejects oversized streamed JSON without trusting Content-Length', async () => {
    const response = await router.fetch(
      new Request('https://poker.example/api/rooms', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: ' '.repeat(MAX_HTTP_BYTES + 1),
      }),
      env(),
    )
    expect(response.status).toBe(413)
  })
  it('waits for a slow join request without holding up the room', async () => {
    const toRoom = vi.fn(async () => new Response('{}', { status: 201 }))
    let finish = () => {}
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"name":'))
        finish = () => {
          controller.enqueue(new TextEncoder().encode('"Maya"}'))
          controller.close()
        }
      },
    })
    const joining = router.fetch(
      new Request('https://poker.example/api/rooms/ABC234/join', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        duplex: 'half',
      } as RequestInit),
      { ...env(), POKER_ROOMS: { getByName: () => ({ fetch: toRoom }) } } as unknown as Env,
    )
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(toRoom).not.toHaveBeenCalled()
    finish()
    expect((await joining).status).toBe(201)
    expect(toRoom).toHaveBeenCalledOnce()
  })
  it('rejects lookalike JSON media types', async () => {
    const response = await router.fetch(
      new Request('https://poker.example/api/rooms', {
        method: 'POST',
        headers: { 'content-type': 'application/jsonp' },
        body: '{}',
      }),
      env(),
    )
    expect(response.status).toBe(415)
  })
  it('returns a controlled 400 for invalid input rather than internal validation details', async () => {
    const response = await router.fetch(
      new Request('https://poker.example/api/rooms', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
      env(),
    )
    expect(response.status).toBe(400)
    expect(await response.text()).not.toContain('Zod')
  })
})
