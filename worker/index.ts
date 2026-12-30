import { ZodError } from 'zod'
import { readJson, RequestError, ROOM_TTL_MS, MAX_MESSAGE_BYTES, EVENT_RETENTION } from './safety'
import type {
  ClientCommandMessage,
  RoomEvent,
  RoomSettings,
  RoomState,
  ServerMessage,
  SessionResponse,
} from '../shared/types'
import { addGuest, applyCommand, createRoomState, GameError, roomChipBalance } from '../engine/game'
import { clientCommandSchema, createRoomSchema, joinRoomSchema } from '../shared/protocol'

interface RoomRecord {
  state: RoomState
  sessions: Record<string, string>
  processedCommands: Record<string, number>
  undoSnapshot?: { afterSequence: number; actorId: string; expiresAt: number; state: RoomState }
}

interface SocketAttachment {
  playerId: string
  token: string
  windowStart?: number
  messages?: number
}

const ROOM_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...(status === 429 ? { 'retry-after': '60' } : {}),
    },
  })

const errorResponse = (error: unknown) => {
  if (error instanceof RequestError) return json({ error: error.message }, error.status)
  if (error instanceof GameError) return json({ error: error.message }, 400)
  if (error instanceof ZodError)
    return json({ error: 'Some details are invalid. Check the name and amounts.' }, 400)
  console.error('Room request failed', error instanceof Error ? error.name : 'UnknownError')
  return json({ error: 'The table is temporarily unavailable. Please retry.' }, 503)
}

const sessionToken = () => `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '')

const roomCode = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, (value) => ROOM_ALPHABET[value % ROOM_ALPHABET.length]).join('')
}

const parseJson = readJson

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const origin = request.headers.get('origin')
    if (origin && origin !== url.origin) return json({ error: 'Open this table from its own website.' }, 403)
    const ip = request.headers.get('cf-connecting-ip') ?? 'local'
    const limiter =
      request.method === 'POST' && url.pathname === '/api/rooms'
        ? env.CREATE_LIMIT
        : request.method === 'POST' && url.pathname.endsWith('/join')
          ? env.JOIN_LIMIT
          : env.API_LIMIT
    if (!(await limiter.limit({ key: ip })).success)
      return json({ error: 'Too many attempts. Wait a minute and try again.' }, 429)

    if (request.method === 'POST' && url.pathname === '/api/rooms') {
      try {
        const input = createRoomSchema.parse(await parseJson(request))
        if (input.bigBlind < input.smallBlind)
          throw new GameError('Big blind must be at least the small blind.')
        if (input.defaultBuyIn < input.bigBlind * 10)
          throw new GameError('Starting stack must be at least 10 big blinds.')

        for (let attempt = 0; attempt < 5; attempt += 1) {
          const code = roomCode()
          const stub = env.POKER_ROOMS.getByName(code)
          const response = await stub.fetch(
            new Request(`https://room.internal/create`, {
              method: 'POST',
              body: JSON.stringify({ code, ...input }),
            }),
          )
          if (response.status !== 409) return response
        }
        return json({ error: 'Could not reserve a room code. Please try again.' }, 503)
      } catch (error) {
        return errorResponse(error)
      }
    }

    const match = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})(?:\/(join|snapshot|ws))?$/)
    if (match) {
      const [, code, action = 'snapshot'] = match
      const stub = env.POKER_ROOMS.getByName(code)
      const target = `https://room.internal/${action}`
      if (action !== 'join' || request.method !== 'POST') return stub.fetch(new Request(target, request))
      try {
        // The room handles one request at a time, so a slow upload must finish here and not in there.
        const input = joinRoomSchema.parse(await parseJson(request))
        return await stub.fetch(target, { method: 'POST', body: JSON.stringify(input) })
      } catch (error) {
        return errorResponse(error)
      }
    }

    return json({ error: 'Not found.' }, 404)
  },
} satisfies ExportedHandler<Env>

export class PokerRoom implements DurableObject {
  private readonly ctx: DurableObjectState
  private record: RoomRecord | null = null
  private readonly ready: Promise<void>

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx
    this.ready = this.ctx.blockConcurrencyWhile(async () => {
      this.record = (await this.ctx.storage.get<RoomRecord>('record')) ?? null
      if (this.record) {
        this.record.state.undo ??= null
        // Existing rooms receive a full retention window when first upgraded.
        this.record.state.expiresAt ??= Date.now() + ROOM_TTL_MS
        this.record.state.joinsLocked ??= Boolean(this.record.state.hand)
        const connected = new Set(
          this.ctx
            .getWebSockets()
            .filter((ws) => ws.readyState === WebSocket.OPEN)
            .map((ws) => (ws.deserializeAttachment() as SocketAttachment)?.playerId),
        )
        for (const player of this.record.state.players) {
          player.connected = connected.has(player.id)
          if (!player.connected) player.disconnectedAt ??= Date.now()
        }
        await this.ctx.storage.put('record', this.record)
        if ((await this.ctx.storage.getAlarm()) === null)
          await this.ctx.storage.setAlarm(this.record.state.expiresAt)
      }
      this.ctx.setWebSocketAutoResponse(
        new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'),
      )
    })
  }

  async fetch(request: Request): Promise<Response> {
    await this.ready
    return this.ctx.blockConcurrencyWhile(() => this.handleRequest(request))
  }

  private async handleRequest(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const previous = structuredClone(this.record)
    try {
      if (await this.expireIfDue())
        return json({ error: 'This room expired after 30 days without activity. Start a new table.' }, 410)
      if (request.method === 'POST' && url.pathname === '/create') return await this.create(request)
      if (request.method === 'POST' && url.pathname === '/join') return await this.join(request)
      if (request.method === 'GET' && url.pathname === '/snapshot')
        return this.snapshot(request.headers.get('authorization')?.match(/^Bearer +([^ ]+)$/i)?.[1] ?? null)
      if (request.method === 'GET' && url.pathname === '/ws') return await this.connectWebSocket(request)
      return json({ error: 'Not found.' }, 404)
    } catch (error) {
      this.record = previous
      return errorResponse(error)
    }
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    await this.ready
    return this.ctx.blockConcurrencyWhile(() => this.handleMessage(socket, message))
  }

  private async handleMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (!this.record) return this.send(socket, { type: 'error', message: 'This room no longer exists.' })
    const attachment = socket.deserializeAttachment() as SocketAttachment | null
    if (!attachment || this.record.sessions[attachment.playerId] !== attachment.token) {
      return this.send(socket, { type: 'error', message: 'Your room session expired. Rejoin the room.' })
    }

    if (await this.expireIfDue()) {
      socket.close(1008, 'Room expired')
      return
    }
    if (typeof message !== 'string' || new TextEncoder().encode(message).byteLength > MAX_MESSAGE_BYTES) {
      socket.close(1009, 'Message too large or unsupported')
      return
    }
    const now = Date.now()
    if (!attachment.windowStart || now - attachment.windowStart >= 10000) {
      attachment.windowStart = now
      attachment.messages = 0
    }
    attachment.messages = (attachment.messages ?? 0) + 1
    socket.serializeAttachment(attachment)
    const playerMessages = this.ctx.getWebSockets().reduce((sum, ws) => {
      const other = ws.deserializeAttachment() as SocketAttachment | null
      return (
        sum +
        (other?.playerId === attachment.playerId && now - (other.windowStart ?? 0) < 10000
          ? (other.messages ?? 0)
          : 0)
      )
    }, 0)
    if (playerMessages > 30) {
      socket.close(1008, 'Too many actions. Wait before reconnecting.')
      return
    }
    const previous = structuredClone(this.record)
    let commandId: string | undefined
    try {
      if (typeof message !== 'string') throw new GameError('Unsupported message format.')
      const payload = JSON.parse(message)
      if (payload?.type === 'ping') return this.send(socket, { type: 'pong' })
      if (typeof payload?.commandId === 'string' && payload.commandId.length <= 100)
        commandId = payload.commandId
      const parsed = clientCommandSchema.parse(payload) as ClientCommandMessage
      const dedupeKey = `${attachment.playerId}:${parsed.commandId}`
      commandId = parsed.commandId
      if (this.record.processedCommands[dedupeKey] !== undefined) {
        return this.send(socket, {
          type: 'snapshot',
          state: this.record.state,
          ackCommandId: parsed.commandId,
        })
      }
      if (parsed.expectedSequence !== this.record.state.sequence) {
        return this.send(socket, {
          type: 'error',
          message: 'The table changed before that action arrived. The latest state is now shown.',
          commandId: parsed.commandId,
          state: this.record.state,
        })
      }

      const before = structuredClone(this.record.state)
      const isPlayerAction = ['fold', 'check', 'call', 'raise', 'all-in'].includes(parsed.command.type)
      const canCorrect = isPlayerAction || ['award-pots', 'host-fold'].includes(parsed.command.type)
      const next =
        parsed.command.type === 'undo-last-action' || parsed.command.type === 'host-rewind'
          ? this.undoLastAction(
              attachment.playerId,
              parsed.command.type === 'host-rewind' ? parsed.command.reason : undefined,
            )
          : applyCommand(this.record.state, attachment.playerId, parsed.command)
      if (
        !roomChipBalance(next).balanced ||
        next.players.some((p) =>
          [p.stack, p.buyIn, p.cashOut, p.queuedRebuy, p.pendingRebuy].some(
            (n) => !Number.isSafeInteger(n) || n < 0,
          ),
        )
      ) {
        throw new GameError(
          'That action failed the chip safety check. Nothing was changed; ask the host to review the ledger.',
        )
      }
      if (!['undo-last-action', 'host-rewind'].includes(parsed.command.type)) {
        if (canCorrect) {
          const expiresAt = Date.now() + 5000
          next.undo = isPlayerAction ? { playerId: attachment.playerId, expiresAt } : null
          next.correction = {
            label: next.events[next.events.length - 1]?.message ?? 'Last action',
            afterSequence: next.sequence,
          }
          this.record.undoSnapshot = {
            afterSequence: next.sequence,
            actorId: attachment.playerId,
            expiresAt,
            state: before,
          }
        } else {
          next.undo = null
          next.correction = null
          this.record.undoSnapshot = undefined
        }
      }
      this.record.state = next
      this.record.processedCommands[dedupeKey] = next.sequence
      const ids = Object.keys(this.record.processedCommands)
      if (ids.length > 300) {
        for (const id of ids.slice(0, ids.length - 250)) delete this.record.processedCommands[id]
      }
      await this.persist(next.events[next.events.length - 1])
      this.broadcast({ type: 'snapshot', state: next, ackCommandId: parsed.commandId })
    } catch (error) {
      this.record = previous
      const messageText =
        error instanceof GameError
          ? error.message
          : error instanceof ZodError
            ? 'Invalid action. Nothing was changed.'
            : 'That action could not be saved. Please try again.'
      this.send(socket, { type: 'error', message: messageText, commandId, state: this.record.state })
    }
  }

  async webSocketClose(socket: WebSocket) {
    await this.ready
    await this.ctx.blockConcurrencyWhile(() => this.setConnected(socket, false))
  }

  async webSocketError(socket: WebSocket) {
    await this.ready
    await this.ctx.blockConcurrencyWhile(() => this.setConnected(socket, false))
  }

  private async create(request: Request) {
    if (this.record) return json({ error: 'Room already exists.' }, 409)
    const body = (await request.json()) as {
      code: string
      hostName: string
      smallBlind: number
      bigBlind: number
      defaultBuyIn: number
    }
    const hostId = crypto.randomUUID()
    const token = sessionToken()
    const settings: RoomSettings = {
      smallBlind: body.smallBlind,
      bigBlind: body.bigBlind,
      ante: 0,
      defaultBuyIn: body.defaultBuyIn,
      minBuyIn: Math.min(body.defaultBuyIn, body.bigBlind * 20),
      maxBuyIn: Math.max(body.defaultBuyIn, body.bigBlind * 500),
      maxSeats: 10,
    }
    const state = createRoomState({ code: body.code, hostId, hostName: body.hostName, settings })
    this.record = { state, sessions: { [hostId]: token }, processedCommands: {} }
    await this.persist()
    return json({ roomCode: body.code, playerId: hostId, token, state } satisfies SessionResponse, 201)
  }

  private undoLastAction(actorId: string, hostReason?: string) {
    if (!this.record?.undoSnapshot) throw new GameError('That action can no longer be undone.')
    const snapshot = this.record.undoSnapshot
    if (hostReason !== undefined && actorId !== this.record.state.hostPlayerId)
      throw new GameError('Only the host can reverse an action for the table.')
    const hostCorrection =
      hostReason !== undefined && actorId === this.record.state.hostPlayerId && hostReason.trim().length >= 8
    if (
      snapshot.afterSequence !== this.record.state.sequence ||
      (!hostCorrection && (snapshot.actorId !== actorId || Date.now() > snapshot.expiresAt))
    ) {
      throw new GameError('That action can no longer be undone.')
    }
    const player = this.record.state.players.find((candidate) => candidate.id === actorId)
    const current = this.record.state
    const restored = structuredClone(snapshot.state)
    restored.sequence = current.sequence + 1
    restored.undo = null
    restored.correction = null
    for (const player of restored.players) {
      const latest = current.players.find((p) => p.id === player.id)
      if (latest) {
        player.connected = latest.connected
        player.disconnectedAt = latest.disconnectedAt
      }
    }
    const event: RoomEvent = {
      id: crypto.randomUUID(),
      sequence: restored.sequence,
      type: hostCorrection ? 'host-correction' : 'action-undone',
      actorId,
      message: hostCorrection
        ? `Host reversed the last action: ${hostReason!.trim()}`
        : `${player?.name ?? 'Player'} undid their last action.`,
      at: Date.now(),
      handNumber: restored.hand?.number ?? null,
    }
    restored.events = [...current.events.slice(-99), event]
    this.record.undoSnapshot = undefined
    return restored
  }

  private async join(request: Request) {
    if (!this.record)
      return json(
        {
          error:
            'Room not found or expired after 30 days without activity. Check the code or start a new table.',
        },
        404,
      )
    const { name } = (await request.json()) as { name: string }
    const playerId = crypto.randomUUID()
    const token = sessionToken()
    this.record.state = { ...addGuest(this.record.state, playerId, name), undo: null, correction: null }
    this.record.undoSnapshot = undefined
    this.record.sessions[playerId] = token
    await this.persist(this.record.state.events[this.record.state.events.length - 1])
    this.broadcast({ type: 'snapshot', state: this.record.state })
    return json(
      {
        roomCode: this.record.state.code,
        playerId,
        token,
        state: this.record.state,
      } satisfies SessionResponse,
      201,
    )
  }

  private snapshot(token: string | null) {
    if (!this.record) return json({ error: 'Room not found or expired after 30 days without activity.' }, 404)
    if (!token || !Object.values(this.record.sessions).includes(token))
      return json({ error: 'Rejoin this room to continue.' }, 401)
    return json({ state: this.record.state })
  }

  private async connectWebSocket(request: Request) {
    if (!this.record) return json({ error: 'Room not found or expired after 30 days without activity.' }, 404)
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return json({ error: 'Expected a WebSocket connection.' }, 426)
    const protocols = request.headers
      .get('sec-websocket-protocol')
      ?.split(',')
      .map((value) => value.trim())
    if (protocols?.length !== 2 || protocols[0] !== 'poker-offline')
      return json({ error: 'Rejoin this room to continue.' }, 401)
    const token = protocols[1]
    const session = Object.entries(this.record.sessions).find(([, candidate]) => candidate === token)
    if (!session || !token) return json({ error: 'Rejoin this room to continue.' }, 401)

    const ownSockets = this.ctx
      .getWebSockets()
      .filter(
        (ws) =>
          ws.readyState === WebSocket.OPEN &&
          (ws.deserializeAttachment() as SocketAttachment | null)?.playerId === session[0],
      )
    if (ownSockets.length >= 3)
      return json({ error: 'This player is open on too many tabs. Close another tab and retry.' }, 429)
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    const attachment: SocketAttachment = { playerId: session[0], token }
    server.serializeAttachment(attachment)
    this.ctx.acceptWebSocket(server)
    const player = this.record.state.players.find((candidate) => candidate.id === attachment.playerId)
    if (player) {
      player.connected = true
      player.disconnectedAt = undefined
    }
    await this.persist()
    this.send(server, { type: 'snapshot', state: this.record.state })
    this.broadcast({ type: 'snapshot', state: this.record.state }, server)
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'Sec-WebSocket-Protocol': 'poker-offline' },
    })
  }

  private async setConnected(socket: WebSocket, connected: boolean) {
    await this.ready
    if (!this.record) return
    const attachment = socket.deserializeAttachment() as SocketAttachment | null
    if (!attachment) return
    const hasAnotherSocket =
      connected ||
      this.ctx.getWebSockets().some((candidate) => {
        if (candidate === socket) return false
        const other = candidate.deserializeAttachment() as SocketAttachment | null
        return candidate.readyState === WebSocket.OPEN && other?.playerId === attachment.playerId
      })
    const player = this.record.state.players.find((candidate) => candidate.id === attachment.playerId)
    if (player) {
      player.connected = hasAnotherSocket
      if (!hasAnotherSocket) player.disconnectedAt ??= Date.now()
      else player.disconnectedAt = undefined
    }
    await this.persist()
    this.broadcast({ type: 'snapshot', state: this.record.state })
  }

  private send(socket: WebSocket, message: ServerMessage) {
    try {
      socket.send(JSON.stringify(message))
    } catch {
      // A later reconnect receives the authoritative snapshot.
    }
  }

  private broadcast(message: ServerMessage, except?: WebSocket) {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket !== except) this.send(socket, message)
    }
  }

  async alarm() {
    await this.ready
    await this.ctx.blockConcurrencyWhile(async () => {
      if (!this.record) return
      if (!(await this.expireIfDue())) await this.ctx.storage.setAlarm(this.record.state.expiresAt!)
    })
  }

  private async expireIfDue() {
    if (!this.record || Date.now() < (this.record.state.expiresAt ?? Infinity)) return false
    // A phone actively receiving heartbeat responses is activity, even in a paused room.
    const recent = this.ctx
      .getWebSockets()
      .some((ws) => Date.now() - (this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0) < 60000)
    if (recent) {
      await this.persist()
      return false
    }
    await this.ctx.storage.deleteAll()
    this.record = null
    for (const ws of this.ctx.getWebSockets()) ws.close(1008, 'Room expired after 30 days without activity')
    return true
  }

  private async persist(event?: RoomEvent) {
    if (!this.record) return
    this.record.state.expiresAt = Date.now() + ROOM_TTL_MS
    await this.ctx.storage.transaction(async (transaction) => {
      await transaction.put('record', this.record as RoomRecord)
      if (event) {
        await transaction.put(`event:${String(event.sequence).padStart(10, '0')}`, event)
        // Includes legacy keys; delete in bounded batches to avoid large transactions.
        const old = await transaction.list({
          prefix: 'event:',
          end: `event:${String(Math.max(0, event.sequence - EVENT_RETENTION + 1)).padStart(10, '0')}`,
          limit: 100,
        })
        if (old.size) await transaction.delete([...old.keys()])
      }
      await transaction.setAlarm(this.record!.state.expiresAt!)
    })
  }
}
