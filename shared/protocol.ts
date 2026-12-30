import { z } from 'zod'

const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('set-room-lock'), locked: z.boolean() }),
  z.object({ type: z.literal('take-seat'), seat: z.number().int().min(0).max(9) }),
  z.object({ type: z.literal('sit-out-next') }),
  z.object({ type: z.literal('return-next') }),
  z.object({ type: z.literal('new-hand') }),
  z.object({ type: z.literal('cards-dealt') }),
  z.object({ type: z.literal('fold') }),
  z.object({ type: z.literal('check') }),
  z.object({ type: z.literal('call') }),
  z.object({ type: z.literal('raise'), to: z.number().int().positive().max(1000000000) }),
  z.object({ type: z.literal('all-in') }),
  z.object({ type: z.literal('street-dealt') }),
  z.object({ type: z.literal('runout-complete') }),
  z.object({
    type: z.literal('award-pots'),
    awards: z
      .array(
        z.object({
          potIndex: z.number().int().min(0).max(9),
          winnerIds: z.array(z.string().min(1).max(100)).min(1).max(10),
        }),
      )
      .min(1)
      .max(10),
  }),
  z.object({ type: z.literal('request-rebuy'), amount: z.number().int().positive().max(1000000000) }),
  z.object({ type: z.literal('approve-rebuy'), playerId: z.string().min(1).max(100) }),
  z.object({ type: z.literal('leave-seat') }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('undo-last-action') }),
  z.object({ type: z.literal('host-rewind'), reason: z.string().trim().min(8).max(200) }),
  z.object({ type: z.literal('transfer-host'), playerId: z.string().min(1).max(100) }),
  z.object({ type: z.literal('claim-host') }),
  z.object({
    type: z.literal('host-fold'),
    playerId: z.string().min(1).max(100),
    reason: z.string().trim().min(8).max(200),
  }),
  z.object({
    type: z.literal('correct-chips'),
    fromPlayerId: z.string().min(1).max(100),
    toPlayerId: z.string().min(1).max(100),
    amount: z.number().int().positive().max(1000000000),
    reason: z.string().trim().min(8).max(200),
  }),
  z.object({ type: z.literal('reject-rebuy'), playerId: z.string().min(1).max(100) }),
  z.object({ type: z.literal('begin-review') }),
  z.object({ type: z.literal('confirm-result') }),
  z.object({ type: z.literal('cancel-review') }),
  z.object({ type: z.literal('end-session'), reason: z.string().trim().min(8).max(200).optional() }),
])

export const clientCommandSchema = z.object({
  type: z.literal('command'),
  commandId: z.string().min(8).max(100),
  expectedSequence: z.number().int().min(0),
  command: commandSchema,
})

export const createRoomSchema = z.object({
  hostName: z.string().trim().min(1).max(20),
  smallBlind: z.number().int().positive().max(1000000000),
  bigBlind: z.number().int().positive().max(1000000000),
  defaultBuyIn: z.number().int().positive().max(1000000000),
})

export const joinRoomSchema = z.object({
  name: z.string().trim().min(1).max(20),
})
