import { describe, expect, it } from 'vitest'
import { getBetPresets } from './bet-sizing'

describe('getBetPresets', () => {
  it('calculates raise-to amounts after calling the current bet', () => {
    expect(getBetPresets({ pot: 15, toCall: 5, currentBet: 10, minimum: 20, maximum: 1000 }))
      .toEqual([
        { id: 'min', label: 'Min', value: 20 },
        { id: 'half', label: '½ pot', value: 20 },
        { id: 'three-quarter', label: '¾ pot', value: 25 },
        { id: 'pot', label: 'Pot', value: 30 },
        { id: 'all-in', label: 'All-in', value: 1000 },
      ])
  })

  it('calculates opening bet sizes and clamps them to table limits', () => {
    expect(getBetPresets({ pot: 100, toCall: 0, currentBet: 0, minimum: 10, maximum: 80 }))
      .toEqual([
        { id: 'min', label: 'Min', value: 10 },
        { id: 'half', label: '½ pot', value: 50 },
        { id: 'three-quarter', label: '¾ pot', value: 75 },
        { id: 'pot', label: 'Pot', value: 80 },
        { id: 'all-in', label: 'All-in', value: 80 },
      ])
  })
})
