import { expect, it } from 'vitest'
import { renderChips } from './chip-sound'

it.each([44100, 48000, 96000])('renders a clean chip push and settling tail at %i Hz', (rate) => {
  // Reproducible noise makes the level and timing checks independent of the device.
  let seed = 123
  const clip = renderChips(rate, () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  const peak = (from: number, to: number) =>
    clip
      .subarray(Math.floor(from * rate), Math.floor(to * rate))
      .reduce((max, sample) => Math.max(max, Math.abs(sample)), 0)
  expect(clip.length).toBe(Math.ceil(1.25 * rate))
  expect(peak(0, 0.13)).toBe(0)
  expect(peak(0.14, 0.2)).toBeGreaterThan(0.05)
  const impact = peak(0.49, 0.62)
  expect(impact).toBeGreaterThan(peak(0.24, 0.46))
  expect(peak(0.74, 0.89)).toBeGreaterThan(0.05)
  expect(peak(1, 1.16)).toBeGreaterThan(0.01)
  expect(peak(1.2, 1.25)).toBeLessThan(0.001)
  expect(peak(0, 1.25)).toBeLessThan(0.8)
})
