import { createRoomSchema, joinRoomSchema } from '../shared/protocol'
import { errorResponse, json, readJson, RequestError } from './http'

export { PokerRoom } from './room'

const CODE_LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

const newRoomCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => CODE_LETTERS[byte % 32]).join('')

export default {
  async fetch(request, env) {
    try {
      return await route(request, env)
    } catch (error) {
      return errorResponse(error)
    }
  },
} satisfies ExportedHandler<Env>

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const origin = request.headers.get('origin')
  if (origin && origin !== url.origin) throw new RequestError('Open this table from its own website.', 403)

  const [, code, action] =
    url.pathname.match(/^\/api\/rooms(?:\/([A-Z0-9]{6})(?:\/(join|snapshot|ws))?)?$/) ?? []
  const endpoint = `${request.method} ${code ? (action ?? 'snapshot') : url.pathname}`

  const limit =
    endpoint === 'POST /api/rooms'
      ? env.CREATE_LIMIT
      : endpoint === 'POST join'
        ? env.JOIN_LIMIT
        : env.API_LIMIT
  const { success } = await limit.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' })
  if (!success) throw new RequestError('Too many attempts. Wait a minute and try again.', 429)

  switch (endpoint) {
    case 'POST /api/rooms':
      return createRoom(await readJson(request), env)
    case 'POST join': {
      const { name } = joinRoomSchema.parse(await readJson(request))
      return env.POKER_ROOMS.getByName(code).join(name)
    }
    case 'GET snapshot': {
      const token = request.headers.get('authorization')?.match(/^Bearer +([^ ]+)$/i)?.[1]
      return env.POKER_ROOMS.getByName(code).snapshot(token)
    }
    case 'GET ws':
      return env.POKER_ROOMS.getByName(code).fetch(request)
    default:
      return json({ error: 'Not found.' }, 404)
  }
}

async function createRoom(body: unknown, env: Env) {
  const { hostName, ...setup } = createRoomSchema.parse(body)
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await env.POKER_ROOMS.getByName(newRoomCode()).create(hostName, setup)
    if (response.status !== 409) return response
  }
  throw new RequestError('Could not reserve a room code. Please try again.', 503)
}
