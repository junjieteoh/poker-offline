export const ROOM_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const MAX_MESSAGE_BYTES = 8192
export const MAX_HTTP_BYTES = 4096
export const EVENT_RETENTION = 1000

export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}

// Read incrementally: Content-Length alone is untrusted and may be absent.
export async function readJson(request: Request): Promise<unknown> {
  if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json')
    throw new RequestError('Send a JSON request.', 415)
  const reader = request.body?.getReader()
  if (!reader) throw new RequestError('Request body must be valid JSON.', 400)
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_HTTP_BYTES) {
        await reader.cancel()
        throw new RequestError('Request is too large.', 413)
      }
      chunks.push(value)
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    try {
      return JSON.parse(new TextDecoder().decode(bytes))
    } catch {
      throw new RequestError('Request body must be valid JSON.', 400)
    }
  } finally {
    reader.releaseLock()
  }
}
