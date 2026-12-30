import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'vite'

const vite = await createServer()
await vite.listen()

// Reject non-loopback peers before reading a request. Darwin reports the
// interface-bound listener as *:80 even when its interface is lo0.
const local = createHttpServer()
local.prependListener('connection', (socket) => {
  if (socket.remoteAddress !== '127.0.0.1' || socket.localAddress !== '127.0.0.1') socket.destroy()
})

// Preserve the original Host and Origin, including on WebSocket upgrades.
// Other *.localhost names must never inherit the poker app on port 80.
for (const event of ['request', 'upgrade']) {
  local.on(event, (req, ...args) => {
    if (!/^poker\.localhost(?::80)?$/i.test(req.headers.host ?? '')) {
      req.socket.destroy()
      return
    }
    vite.httpServer.emit(event, req, ...args)
  })
}
local.listen({ fd: Number(process.argv[2]) }, () => {
  console.log('Poker Offline  →  http://poker.localhost')
  vite.printUrls()
})
