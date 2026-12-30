import { ZodError } from 'zod'
import { GameError } from '../engine/table'

export const MAX_REQUEST_BYTES = 4096

export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}

export const json = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: {
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...(status === 429 ? { 'retry-after': '60' } : {}),
    },
  })

export function errorResponse(error: unknown) {
  if (error instanceof RequestError) return json({ error: error.message }, error.status)
  if (error instanceof GameError) return json({ error: error.message }, 400)
  if (error instanceof ZodError)
    return json({ error: 'Some details are invalid. Check the name and amounts.' }, 400)
  console.error('Request failed', error instanceof Error ? error.name : 'UnknownError')
  return json({ error: 'The table is temporarily unavailable. Please retry.' }, 503)
}

/** Reads a small JSON body. It counts the bytes itself, because Content-Length can be missing or wrong. */
export async function readJson(request: Request): Promise<unknown> {
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json')
    throw new RequestError('Send a JSON request.', 415)
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength
    if (size > MAX_REQUEST_BYTES) throw new RequestError('Request is too large.', 413)
    chunks.push(chunk)
  }
  try {
    return JSON.parse(await new Blob(chunks).text())
  } catch {
    throw new RequestError('Request body must be valid JSON.', 400)
  }
}
