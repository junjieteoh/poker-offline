import { useState } from 'react'
import { CircleDollarSign, ShieldCheck } from 'lucide-react'
import { roomChipBalance } from '../../engine/table'
import { formatChips } from '../../shared/format'
import type { RoomState } from '../../shared/types'
import { Sheet } from '../components/Sheet'

export function LedgerSheet({ state, onClose }: { state: RoomState; onClose: () => void }) {
  const [tab, setTab] = useState<'ledger' | 'log'>('ledger')
  const balance = roomChipBalance(state)
  const downloadCsv = () => {
    const rows = [
      ['Player', 'Buy-in', 'Cash-out', 'Stack', 'Net'],
      ...state.players
        .filter((player) => player.buyIn > 0)
        .map((player) => [
          player.name,
          player.buyIn,
          player.cashOut,
          player.stack,
          player.cashOut + player.stack - player.buyIn,
        ]),
    ]
    const csv = rows
      .map((row) =>
        row
          .map(
            (value) =>
              `"${(typeof value === 'string' && /^[=+@\-]/.test(value.trimStart()) ? `'${value}` : String(value)).replaceAll('"', '""')}"`,
          )
          .join(','),
      )
      .join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `poker-offline-${state.code}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }
  return (
    <Sheet
      title="Session"
      subtitle={`Room ${state.code} · ${state.hand?.number ?? 0} hand${state.hand?.number === 1 ? '' : 's'}`}
      onClose={onClose}
      wide
    >
      <div className="segmented sheet-tabs">
        <button className={tab === 'ledger' ? 'active' : ''} onClick={() => setTab('ledger')}>
          Ledger
        </button>
        <button className={tab === 'log' ? 'active' : ''} onClick={() => setTab('log')}>
          Action log
        </button>
      </div>
      {tab === 'ledger' ? (
        <>
          <div className="ledger-balance">
            <ShieldCheck size={19} />
            <div>
              <strong>{balance.balanced ? 'Every chip accounted for' : 'Balance needs attention'}</strong>
              <span>{formatChips(balance.totalIn)} total chips issued</span>
            </div>
          </div>
          <div className="ledger-table">
            <div className="ledger-row ledger-head">
              <span>Player</span>
              <span>Buy-in</span>
              <span>Stack</span>
              <span>Net</span>
            </div>
            {[...state.players]
              .filter((player) => player.buyIn > 0)
              .sort((a, b) => b.cashOut + b.stack - b.buyIn - (a.cashOut + a.stack - a.buyIn))
              .map((player) => {
                const net = player.cashOut + player.stack - player.buyIn
                return (
                  <div className="ledger-row" key={player.id}>
                    <strong>{player.name}</strong>
                    <span>{formatChips(player.buyIn)}</span>
                    <span>{formatChips(player.stack)}</span>
                    <span className={net >= 0 ? 'positive' : 'negative'}>
                      {net > 0 ? '+' : ''}
                      {formatChips(net)}
                    </span>
                  </div>
                )
              })}
          </div>
          <button className="export-button" onClick={downloadCsv}>
            <CircleDollarSign size={17} /> Download ledger CSV
          </button>
        </>
      ) : (
        <div className="event-log">
          {[...state.events].reverse().map((event) => (
            <div key={event.id}>
              <span>{new Date(event.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              <p>{event.message}</p>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  )
}
