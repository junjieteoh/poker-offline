import { useState } from 'react'
import { Check } from 'lucide-react'
import { formatChips } from '../../shared/format'
import type { GameCommand } from '../../shared/protocol'
import type { RoomState } from '../../shared/types'
import { Sheet } from '../components/Sheet'

export function ShowdownSheet({
  state,
  pending,
  send,
  onClose,
}: {
  state: RoomState
  pending: boolean
  send: (command: GameCommand) => boolean
  onClose: () => void
}) {
  const pots = state.hand?.pots ?? []
  const [winners, setWinners] = useState<Record<number, string[]>>({})
  const toggle = (potIndex: number, playerId: string) =>
    setWinners((current) => ({
      ...current,
      [potIndex]: current[potIndex]?.includes(playerId)
        ? current[potIndex].filter((id) => id !== playerId)
        : [...(current[potIndex] ?? []), playerId],
    }))
  const ready = pots.length > 0 && pots.every((_, index) => (winners[index]?.length ?? 0) > 0)
  const simple =
    pots.length === 1 && winners[0]?.length === 1
      ? state.players.find((player) => player.id === winners[0][0])
      : null
  const submit = () => {
    if (!ready) return
    if (
      send({
        type: 'award-pots',
        awards: pots.map((_, potIndex) => ({ potIndex, winnerIds: winners[potIndex] })),
      })
    )
      onClose()
  }

  return (
    <Sheet
      title="Choose the winners"
      subtitle="Use the physical cards. Tap multiple players for a tie."
      onClose={onClose}
      wide
    >
      <div className="pots-list">
        {pots.map((pot, index) => (
          <section className="award-pot" key={index}>
            <header>
              <span>{index === 0 ? 'Main pot' : `Side pot ${index}`}</span>
              <strong>{formatChips(pot.amount)}</strong>
            </header>
            <div className="winner-grid">
              {pot.eligiblePlayerIds.map((id) => {
                const player = state.players.find((candidate) => candidate.id === id)!
                const selected = winners[index]?.includes(id)
                return (
                  <button className={selected ? 'selected' : ''} key={id} onClick={() => toggle(index, id)}>
                    <span>{player.name.slice(0, 1).toUpperCase()}</span>
                    <strong>{player.name}</strong>
                    {selected && <Check size={17} />}
                  </button>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      <button className="sheet-primary" disabled={!ready || pending} onClick={submit}>
        {simple
          ? `Award ${formatChips(pots[0].amount)} to ${simple.name}`
          : ready
            ? `Award ${pots.length} pot${pots.length === 1 ? '' : 's'}`
            : 'Choose every pot winner'}
      </button>
    </Sheet>
  )
}
