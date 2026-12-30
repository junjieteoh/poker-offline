import { useMemo, useState, type CSSProperties } from 'react'
import { Minus, Plus } from 'lucide-react'
import { legalActions } from '../../engine/hand'
import { formatChips } from '../../shared/format'
import type { GameCommand } from '../../shared/protocol'
import type { Player, RoomState } from '../../shared/types'
import { Sheet } from '../components/Sheet'
import { getBetPresets } from './bet-sizing'

export function RaiseSheet({
  state,
  me,
  actions,
  pending,
  send,
  onClose,
}: {
  state: RoomState
  me: Player
  actions: NonNullable<ReturnType<typeof legalActions>>
  pending: boolean
  send: (command: GameCommand) => boolean
  onClose: () => void
}) {
  const pot = state.hand?.pots.reduce((sum, item) => sum + item.amount, 0) ?? 0
  const minimum = actions.minimumRaiseTo ?? actions.maximumTo
  const chipStep = Math.max(1, state.settings.bigBlind)
  const [amount, setAmount] = useState(minimum)
  const [selectedPreset, setSelectedPreset] = useState('min')
  const quickAmounts = useMemo(
    () =>
      getBetPresets({
        pot,
        toCall: actions.toCall,
        currentBet: state.hand?.currentBet ?? 0,
        minimum,
        maximum: actions.maximumTo,
      }),
    [actions.maximumTo, actions.toCall, minimum, pot, state.hand?.currentBet],
  )
  const clamped = Math.max(minimum, Math.min(actions.maximumTo, Number.isFinite(amount) ? amount : minimum))
  const isAllIn = clamped === actions.maximumTo
  const sliderProgress =
    actions.maximumTo === minimum ? 100 : ((clamped - minimum) / (actions.maximumTo - minimum)) * 100

  const chooseAmount = (value: number, preset: string | null = null) => {
    setAmount(Math.max(minimum, Math.min(actions.maximumTo, Math.round(value))))
    setSelectedPreset(preset ?? '')
  }

  const submit = () => {
    if (send(isAllIn ? { type: 'all-in' } : { type: 'raise', to: clamped })) onClose()
  }

  return (
    <Sheet
      title={state.hand?.currentBet ? 'Raise' : 'Bet'}
      subtitle={`Pot ${formatChips(pot)} · Stack ${formatChips(me.stack)}${actions.toCall ? ` · Call ${formatChips(actions.toCall)}` : ''}`}
      onClose={onClose}
      variant="raise"
    >
      <div className="raise-amount">
        <span>{state.hand?.currentBet ? 'Raise to' : 'Bet amount'}</span>
        <strong>{formatChips(clamped)}</strong>
      </div>
      <p className="raise-explanation">
        Add {formatChips(clamped - (state.hand?.streetContributions[me.id] ?? 0))} chips · Total bet{' '}
        {formatChips(clamped)}
      </p>

      <div className="quick-bets" aria-label="Quick bet sizes">
        {quickAmounts.map((preset) => (
          <button
            aria-pressed={selectedPreset === preset.id}
            className={selectedPreset === preset.id ? 'active' : ''}
            key={preset.id}
            onClick={() => chooseAmount(preset.value, preset.id)}
          >
            <span>{preset.label}</span>
            <small>{formatChips(preset.value)}</small>
          </button>
        ))}
      </div>

      <div className="amount-editor">
        <button
          aria-label={`Decrease by ${formatChips(chipStep)}`}
          onClick={() => chooseAmount(clamped - chipStep)}
        >
          <Minus size={20} />
        </button>
        <label>
          <span>Exact chips</span>
          <input
            className="exact-amount"
            aria-label="Exact chip amount"
            inputMode="numeric"
            value={amount}
            onFocus={(event) => event.currentTarget.select()}
            enterKeyHint="done"
            onChange={(event) => {
              setAmount(Number(event.target.value.replace(/\D/g, '')))
              setSelectedPreset('')
            }}
            onBlur={() => chooseAmount(amount)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
          />
        </label>
        <button
          aria-label={`Increase by ${formatChips(chipStep)}`}
          onClick={() => chooseAmount(clamped + chipStep)}
        >
          <Plus size={20} />
        </button>
      </div>

      <div className="slider-row">
        <span>{formatChips(minimum)}</span>
        <input
          className="raise-slider"
          style={{ '--raise-progress': `${sliderProgress}%` } as CSSProperties}
          aria-label="Raise amount slider"
          type="range"
          min={minimum}
          max={actions.maximumTo}
          step={1}
          value={clamped}
          onChange={(event) => chooseAmount(Number(event.target.value))}
        />
        <span>{formatChips(actions.maximumTo)}</span>
      </div>
      <button className="sheet-primary" disabled={pending} onClick={submit}>
        {isAllIn
          ? `All-in ${formatChips(clamped)}`
          : `${state.hand?.currentBet ? 'Raise' : 'Bet'} to ${formatChips(clamped)}`}
      </button>
    </Sheet>
  )
}
