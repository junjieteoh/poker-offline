export interface BetSizingInput {
  pot: number
  toCall: number
  currentBet: number
  minimum: number
  maximum: number
}

export interface BetPreset {
  id: 'min' | 'half' | 'three-quarter' | 'pot' | 'all-in'
  label: string
  value: number
}

export function getBetPresets({ pot, toCall, currentBet, minimum, maximum }: BetSizingInput): BetPreset[] {
  const potAfterCall = pot + toCall
  const clamp = (value: number) => Math.max(minimum, Math.min(maximum, Math.round(value)))

  return [
    { id: 'min', label: 'Min', value: minimum },
    { id: 'half', label: '½ pot', value: clamp(currentBet + potAfterCall * 0.5) },
    { id: 'three-quarter', label: '¾ pot', value: clamp(currentBet + potAfterCall * 0.75) },
    { id: 'pot', label: 'Pot', value: clamp(currentBet + potAfterCall) },
    { id: 'all-in', label: 'All-in', value: maximum },
  ]
}
