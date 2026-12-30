import { expect, test } from '@playwright/test'
import type { GameCommand } from '../shared/protocol'
import type { RoomState, ServerMessage, SessionResponse } from '../shared/types'

/** One phone, without a browser. It keeps the latest table, as the app does. */
class Phone {
  state!: RoomState
  private replies = new Map<string, ServerMessage>()
  private constructor(
    readonly session: SessionResponse,
    readonly socket: WebSocket,
  ) {
    socket.addEventListener('message', ({ data }) => {
      const message: ServerMessage = JSON.parse(data)
      if (message.type === 'pong') return
      if (message.state) this.state = message.state
      const id = message.type === 'snapshot' ? message.ackCommandId : message.commandId
      if (id) this.replies.set(id, message)
    })
  }
  static async connect(baseURL: string, session: SessionResponse) {
    const url = `${baseURL.replace(/^http/, 'ws')}/api/rooms/${session.roomCode}/ws`
    const phone = new Phone(session, new WebSocket(url, ['poker-offline', session.token]))
    await expect.poll(() => Boolean(phone.state)).toBe(true)
    return phone
  }
  async send(
    command: GameCommand,
    { id = crypto.randomUUID() as string, sequence = this.state.sequence } = {},
  ) {
    this.replies.delete(id)
    this.socket.send(JSON.stringify({ type: 'command', commandId: id, expectedSequence: sequence, command }))
    await expect.poll(() => this.replies.has(id), { intervals: [10] }).toBe(true)
    return this.replies.get(id)!
  }
}

test('ten phones play a night, from the first deal to the final results', async ({ request, baseURL }) => {
  const post = (path: string, data: object) => request.post(`/api/rooms${path}`, { data })
  const setup = { hostName: 'Host', smallBlind: 10, bigBlind: 20, defaultBuyIn: 2000 }
  const phones = [await Phone.connect(baseURL!, await (await post('', setup)).json())]
  const [host] = phones
  const room = host.session.roomCode
  const inSync = () =>
    expect.poll(() => new Set(phones.map((phone) => phone.state.sequence)).size, { intervals: [10] }).toBe(1)
  const play = async (phone: Phone, command: GameCommand, options?: { id: string; sequence: number }) => {
    await inSync()
    expect(await phone.send(command, options)).toMatchObject({ type: 'snapshot' })
    await inSync()
  }
  const actor = () => phones.find(({ session }) => session.playerId === host.state.hand!.actorPlayerId)

  try {
    for (let seat = 1; seat < 10; seat++) {
      const guest = await (await post(`/${room}/join`, { name: `Guest ${seat}` })).json()
      phones.push(await Phone.connect(baseURL!, guest))
      await play(phones[seat], { type: 'take-seat', seat })
    }

    const repeated = { id: crypto.randomUUID(), sequence: host.state.sequence }
    await play(host, { type: 'new-hand' }, repeated)
    await play(host, { type: 'new-hand' }, repeated)
    expect(host.state.sequence).toBe(repeated.sequence + 1)
    expect((await post(`/${room}/join`, { name: 'Uninvited' })).status()).toBe(400)

    await play(host, { type: 'cards-dealt' })
    const first = actor()!
    await play(first, { type: 'fold' })
    await play(first, { type: 'undo-last-action' })
    expect(actor()).toBe(first)

    while (actor()) await play(actor()!, { type: 'all-in' })
    expect(host.state.phase).toBe('runout')
    await play(host, { type: 'runout-complete' })
    const { pots } = host.state.hand!
    await play(host, {
      type: 'award-pots',
      awards: pots.map(({ eligiblePlayerIds }, potIndex) => ({ potIndex, winnerIds: eligiblePlayerIds })),
    })
    expect(host.state.players.map((player) => player.stack)).toEqual(Array(10).fill(2000))

    phones[1].socket.close()
    await expect.poll(() => host.state.players[1].connected).toBe(false)
    phones[1] = await Phone.connect(baseURL!, phones[1].session)
    await play(host, { type: 'transfer-host', playerId: phones[1].session.playerId })
    expect(await host.send({ type: 'begin-review' })).toMatchObject({ type: 'error' })
    await play(phones[1], { type: 'begin-review' })
    for (const phone of phones) await play(phone, { type: 'confirm-result' })
    await play(phones[1], { type: 'end-session' })
    expect(host.state.phase).toBe('closed')
    expect(host.state.players.map((player) => player.cashOut)).toEqual(Array(10).fill(2000))
  } finally {
    for (const phone of phones) phone.socket.close()
  }
})
