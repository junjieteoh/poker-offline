import { navigate } from '../browser/navigation'

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <button
      className={`brand ${compact ? 'brand--compact' : ''}`}
      onClick={() => navigate('/')}
      aria-label="Poker Offline home"
    >
      <span className="brand__mark">
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path d="M16 3.5C13.6 7.8 5.7 12.1 5.7 18.4c0 3.8 2.7 6.7 6.2 6.7 1.9 0 3.4-.9 4.1-2.5-.2 3.1-1.3 5.4-3.7 7.4h7.4c-2.4-2-3.5-4.3-3.7-7.4.7 1.6 2.2 2.5 4.1 2.5 3.5 0 6.2-2.9 6.2-6.7C26.3 12.1 18.4 7.8 16 3.5Z" />
          <path className="brand__stem" d="M16 18.5v8" />
        </svg>
      </span>
      <span>
        <strong>Poker Offline</strong>
        {!compact && <small>Physical cards · Virtual chips</small>}
      </span>
    </button>
  )
}
