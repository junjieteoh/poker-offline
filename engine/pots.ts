import type { HandState, Pot } from '../shared/types'

// Only players still in the hand split a pot. Folded chips fill the pots they reach.
export function buildPots(hand: HandState): Pot[] {
  const contributions = Object.entries(hand.totalContributions).filter(([, amount]) => amount > 0)
  const live = contributions.filter(([id]) => !hand.foldedPlayerIds.includes(id))
  const levels = [...new Set(live.map(([, amount]) => amount))].toSorted((a, b) => a - b)
  return levels.map((level, index) => {
    const from = levels[index - 1] ?? 0
    const to = index === levels.length - 1 ? Infinity : level
    return {
      amount: contributions.reduce((sum, [, amount]) => sum + Math.max(0, Math.min(amount, to) - from), 0),
      eligiblePlayerIds: live.filter(([, amount]) => amount >= level).map(([id]) => id),
    }
  })
}
