import type { ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function NumberInput({
  value,
  onChange,
  large = false,
}: {
  value: number
  onChange: (value: number) => void
  large?: boolean
}) {
  return (
    <input
      className={large ? 'number-input number-input--large' : 'number-input'}
      type="number"
      inputMode="numeric"
      min={1}
      step={1}
      value={value || ''}
      onChange={(event) => onChange(Number(event.target.value) || 0)}
    />
  )
}

export function PrimaryButton({ children, loading = false }: { children: ReactNode; loading?: boolean }) {
  return (
    <button className="primary-button" disabled={loading}>
      {loading ? <LoaderCircle className="spin" size={20} /> : children}
    </button>
  )
}

export function InlineError({ children }: { children: ReactNode }) {
  return (
    <div className="inline-error" role="alert">
      {children}
    </div>
  )
}
