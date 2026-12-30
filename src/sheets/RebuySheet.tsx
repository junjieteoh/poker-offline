import { useState } from 'react'
import { Clock3 } from 'lucide-react'
import { formatChips } from '../../shared/format'
import type { GameCommand } from '../../shared/protocol'
import type { Player, RoomState } from '../../shared/types'
import { Sheet } from '../components/Sheet'
import { Field } from '../components/form'

export function RebuySheet({
  state,
  me,
  pending,
  send,
  onClose,
}: {
  state: RoomState
  me: Player
  pending: boolean
  send: (command: GameCommand) => boolean
  onClose: () => void
}) {
  const [amount, setAmount] = useState(state.settings.defaultBuyIn)
  const unavailable = me.pendingRebuy > 0 || me.queuedRebuy > 0
  const submit = () => {
    if (send({ type: 'request-rebuy', amount })) onClose()
  }
  return (
    <Sheet title="Add chips" subtitle={`Current stack ${formatChips(me.stack)}`} onClose={onClose}>
      {unavailable ? (
        <div className="ledger-balance">
          <Clock3 size={20} />
          <div>
            <strong>Rebuy already requested</strong>
            <span>The host will approve it for the next hand.</span>
          </div>
        </div>
      ) : (
        <>
          <div className="raise-amount">
            <span>Add to stack</span>
            <strong>{formatChips(amount)}</strong>
          </div>
          <div className="quick-bets">
            {[0.5, 1, 2].map((multiple) => {
              const value = Math.round(state.settings.defaultBuyIn * multiple)
              return (
                <button
                  key={multiple}
                  className={amount === value ? 'active' : ''}
                  onClick={() => setAmount(value)}
                >
                  {multiple}×
                </button>
              )
            })}
          </div>
          <Field label="Chip amount">
            <input
              className="exact-amount"
              inputMode="numeric"
              value={amount}
              onChange={(event) => setAmount(Number(event.target.value.replace(/\D/g, '')))}
            />
          </Field>
          <button
            className="sheet-primary"
            disabled={pending || amount < state.settings.minBuyIn || amount > state.settings.maxBuyIn}
            onClick={submit}
          >
            Request {formatChips(amount)} chips
          </button>
          <p className="sheet-note">
            Host approval is required. Chips requested during a hand are added after it ends.
          </p>
        </>
      )}
    </Sheet>
  )
}
