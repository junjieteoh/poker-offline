import { DurableObject } from 'cloudflare:workers'
import { ZodError } from 'zod'
import { createRoomState, tableSettings } from '../engine/game'
import { addGuest } from '../engine/seats'
import { GameError } from '../engine/table'
import { play, type Table } from '../engine/undo'
import { clientCommandSchema, type TableSetup } from '../shared/protocol'
import type { RoomState, ServerMessage, SessionResponse } from '../shared/types'
import { errorResponse, json, RequestError } from './http'

export const ROOM_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000
export const MAX_MESSAGE_BYTES = 8192
const MESSAGE_WINDOW_MS = 10_000
const MAX_MESSAGES_PER_WINDOW = 30
const MAX_TABS_PER_PLAYER = 3
const REMEMBERED_COMMANDS = 300

/** Everything a room keeps. It is saved as one value, because every action reads and changes it as a whole. */
interface RoomRecord extends Table {
  /** Player ID to secret token. */
  sessions: Record<string, string>
  /** Commands already applied, so that a phone can safely send one again. */
  processedCommands: Record<string, number>
}

/** Kept with each connection, so it survives when Cloudflare puts an idle room to sleep. */
interface Connection {
  playerId: string
  token: string
  windowStart: number
  messages: number
}

/**
 * One poker room. Reading, changing and saving the record never waits for anything, so two actions
 * cannot overlap. Cloudflare holds every outgoing message until the save before it is on disk.
 */
export class PokerRoom extends DurableObject<Env> {
  private record: RoomRecord | undefined

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'))
    const saved = ctx.storage.kv.get<RoomRecord>('record')
    if (saved) this.record = { ...saved, state: this.reconnect(withDefaults(saved.state)) }
  }

  async create(hostName: string, setup: TableSetup) {
    if (this.record) return json({ error: 'Room already exists.' }, 409)
    try {
      const code = this.ctx.id.name!
      const hostId = crypto.randomUUID()
      const state = createRoomState({ code, hostId, hostName, settings: tableSettings(setup) })
      const response = this.admit(hostId, { state, sessions: {}, processedCommands: {} })
      await this.ctx.storage.setAlarm(Date.now() + ROOM_LIFETIME_MS)
      return response
    } catch (error) {
      return errorResponse(error)
    }
  }

  join(name: string) {
    try {
      const record = this.open()
      const playerId = crypto.randomUUID()
      const response = this.admit(playerId, { ...record, state: addGuest(record.state, playerId, name) })
      this.broadcast()
      return response
    } catch (error) {
      return errorResponse(error)
    }
  }

  snapshot(token: string | undefined) {
    try {
      const record = this.open()
      if (!playerWithToken(record, token)) throw rejoin()
      return json({ state: record.state })
    } catch (error) {
      return errorResponse(error)
    }
  }

  /** Opens the live connection. The token travels as the second WebSocket protocol, never in the URL. */
  override fetch(request: Request) {
    try {
      const record = this.open()
      if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
        throw new RequestError('Expected a WebSocket connection.', 426)
      const [app, token, ...rest] = (request.headers.get('sec-websocket-protocol') ?? '').split(/\s*,\s*/)
      const playerId = playerWithToken(record, token)
      if (app !== 'poker-offline' || rest.length || !playerId) throw rejoin()
      if (this.connectionsOf(playerId).length >= MAX_TABS_PER_PLAYER)
        throw new RequestError('This player is open on too many tabs. Close another tab and retry.', 429)

      const [client, server] = Object.values(new WebSocketPair())
      server.serializeAttachment({ playerId, token, windowStart: 0, messages: 0 } satisfies Connection)
      this.ctx.acceptWebSocket(server)
      this.save({ ...record, state: withConnection(record.state, playerId, true) })
      this.broadcast()
      return new Response(null, {
        status: 101,
        webSocket: client,
        headers: { 'sec-websocket-protocol': 'poker-offline' },
      })
    } catch (error) {
      return errorResponse(error)
    }
  }

  override webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const connection = connectionOf(socket)
    const { record } = this
    if (!record || this.expireIfDue()) return socket.close(1008, 'Room expired')
    if (record.sessions[connection.playerId] !== connection.token)
      return send(socket, { type: 'error', message: 'Your room session expired. Rejoin the room.' })
    if (typeof message !== 'string' || new TextEncoder().encode(message).byteLength > MAX_MESSAGE_BYTES)
      return socket.close(1009, 'Message too large or unsupported')
    if (this.isFlooding(socket, connection))
      return socket.close(1008, 'Too many actions. Wait before reconnecting.')

    let commandId: string | undefined
    try {
      const payload = JSON.parse(message)
      if (typeof payload?.commandId === 'string') commandId = payload.commandId.slice(0, 100)
      const { command, expectedSequence, commandId: id } = clientCommandSchema.parse(payload)
      const key = `${connection.playerId}:${id}`
      if (key in record.processedCommands)
        return send(socket, { type: 'snapshot', state: record.state, ackCommandId: id })
      if (expectedSequence !== record.state.sequence)
        throw new GameError('The table changed before that action arrived. The latest state is now shown.')

      const table = play(record, connection.playerId, command)
      const processed = Object.entries(record.processedCommands).slice(1 - REMEMBERED_COMMANDS)
      this.save({
        ...record,
        ...table,
        processedCommands: { ...Object.fromEntries(processed), [key]: table.state.sequence },
      })
      this.broadcast(id)
    } catch (error) {
      send(socket, { type: 'error', message: explain(error), commandId, state: record.state })
    }
  }

  override webSocketClose(socket: WebSocket) {
    this.disconnect(socket)
  }

  override webSocketError(socket: WebSocket) {
    this.disconnect(socket)
  }

  /** Runs 30 days after the room was created or last checked, and again until nobody has used it for 30 days. */
  override async alarm() {
    if (this.record && !this.expireIfDue()) await this.ctx.storage.setAlarm(this.record.state.expiresAt!)
  }

  private open() {
    if (!this.record || this.expireIfDue())
      throw new RequestError(
        'Room not found or expired after 30 days without activity. Check the code or start a new table.',
        404,
      )
    return this.record
  }

  private admit(playerId: string, record: RoomRecord) {
    const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '')
    const { state } = this.save({ ...record, sessions: { ...record.sessions, [playerId]: token } })
    return json({ roomCode: state.code, playerId, token, state } satisfies SessionResponse, 201)
  }

  /** If the save fails it throws, and the room in memory stays as it was. */
  private save(record: RoomRecord) {
    const state = { ...record.state, expiresAt: Date.now() + ROOM_LIFETIME_MS }
    this.ctx.storage.kv.put('record', { ...record, state })
    return (this.record = { ...record, state })
  }

  private expireIfDue() {
    if (!this.record || Date.now() < this.record.state.expiresAt!) return false
    const sockets = this.ctx.getWebSockets()
    // An open phone sends a heartbeat every few seconds, which counts as using the room.
    const lastHeartbeats = sockets.map((ws) => this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0)
    if (Date.now() - Math.max(...lastHeartbeats) < 60_000) {
      this.save(this.record)
      return false
    }
    this.record = undefined
    this.ctx.waitUntil(this.ctx.storage.deleteAll())
    for (const socket of sockets) socket.close(1008, 'Room expired after 30 days without activity')
    return true
  }

  private disconnect(socket: WebSocket) {
    if (!this.record) return
    const { playerId } = connectionOf(socket)
    const stillConnected = this.connectionsOf(playerId).some((other) => other !== socket)
    this.save({ ...this.record, state: withConnection(this.record.state, playerId, stillConnected) })
    this.broadcast()
  }

  /** After a restart, the open connections say who is here. */
  private reconnect(state: RoomState) {
    return state.players.reduce(
      (next, { id }) => withConnection(next, id, this.connectionsOf(id).length > 0),
      state,
    )
  }

  private connectionsOf(playerId: string) {
    return this.ctx
      .getWebSockets()
      .filter((ws) => ws.readyState === WebSocket.OPEN && connectionOf(ws).playerId === playerId)
  }

  private isFlooding(socket: WebSocket, connection: Connection) {
    const now = Date.now()
    const isRecent = ({ windowStart }: Connection) => now - windowStart < MESSAGE_WINDOW_MS
    socket.serializeAttachment(
      isRecent(connection)
        ? { ...connection, messages: connection.messages + 1 }
        : { ...connection, windowStart: now, messages: 1 },
    )
    const recent = this.connectionsOf(connection.playerId).map(connectionOf).filter(isRecent)
    return recent.reduce((sum, { messages }) => sum + messages, 0) > MAX_MESSAGES_PER_WINDOW
  }

  private broadcast(ackCommandId?: string) {
    for (const socket of this.ctx.getWebSockets())
      send(socket, { type: 'snapshot', state: this.record!.state, ackCommandId })
  }
}

/** A room can be weeks old, so a release must be able to open rooms saved by earlier ones. */
function withDefaults(saved: RoomState): RoomState {
  return {
    ...saved,
    undo: saved.undo ?? null,
    correction: saved.correction ?? null,
    review: saved.review ?? null,
    joinsLocked: saved.joinsLocked ?? Boolean(saved.hand),
    expiresAt: saved.expiresAt ?? Date.now() + ROOM_LIFETIME_MS,
  }
}

function withConnection(state: RoomState, playerId: string, connected: boolean): RoomState {
  const players = state.players.map((player) => {
    if (player.id !== playerId) return player
    const { disconnectedAt = Date.now(), ...rest } = player
    return connected ? { ...rest, connected } : { ...rest, connected, disconnectedAt }
  })
  return { ...state, players }
}

const connectionOf = (socket: WebSocket) => socket.deserializeAttachment() as Connection

const playerWithToken = ({ sessions }: RoomRecord, token: string | undefined) =>
  Object.keys(sessions).find((playerId) => sessions[playerId] === token)

const rejoin = () => new RequestError('Rejoin this room to continue.', 401)

function explain(error: unknown) {
  if (error instanceof GameError) return error.message
  if (error instanceof ZodError || error instanceof SyntaxError) return 'Invalid action. Nothing was changed.'
  console.error('Command failed', error instanceof Error ? error.name : 'UnknownError')
  return 'That action could not be saved. Please try again.'
}

function send(socket: WebSocket, message: ServerMessage) {
  try {
    socket.send(JSON.stringify(message))
  } catch {
    // The phone is gone. It gets the whole table again when it reconnects.
  }
}
