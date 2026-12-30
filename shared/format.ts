export function formatChips(value: number) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(value)
}

export const formatNet = (value: number) => `${value > 0 ? '+' : ''}${formatChips(value)}`
