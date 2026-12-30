// Times in seconds, measured from server confirmation. Each loose disc
// drops twice as its rim rocks on the felt (see hop in all-in.css).
const drops = [0.505, 0.557, 0.604]
const flight = 0.535

// Render the short sound in one buffer so the individual contacts stay
// synchronized on phones even when the browser misses an animation frame.
export function renderChips(rate: number, noise = Math.random) {
  const samples = new Float32Array(Math.ceil(rate * 1.25))
  const tau = Math.PI * 2
  function contact(at: number, level: number, pitch: number, body = false) {
    // A fast broadband transient excites several inharmonic ceramic modes.
    // The felt softens the initial strike. The tabletop resonates longer.
    const start = Math.round(at * rate)
    const frequency = pitch * (0.95 + noise() * 0.1)
    const decay = body ? 67 : 182
    for (let i = 0; i < rate * 0.095; i++) {
      const t = i / rate
      const phase = tau * frequency * t
      const attack = Math.min(1, t * 5500)
      const strike = (noise() * 2 - 1) * Math.exp(-380 * t) * (body ? 0.26 : 1.48)
      const ring =
        (body ? 1 : 0.56) * Math.sin(phase) +
        0.46 * Math.sin(phase * 1.73 + 0.4) +
        0.28 * Math.sin(phase * 2.68) +
        0.15 * Math.sin(phase * 4.16)
      samples[start + i] += level * attack * (strike + ring * Math.exp(-decay * t))
    }
  }

  // The soft, textured slide builds with hand speed and stops as the stacks brake.
  let soft = 0,
    grain = 0
  for (let i = Math.floor(rate * 0.185); i < rate * 0.585; i++) {
    const t = i / rate
    const speed = Math.sin((Math.PI * (t - 0.185)) / 0.4) ** 2
    const white = noise() * 2 - 1
    soft += (white - soft) * (1 - Math.exp((-tau * 430) / rate))
    grain += (white - grain) * (1 - Math.exp((-tau * (900 + speed * 2400)) / rate))
    samples[i] = speed * (soft * 0.19 + (grain - soft) * 0.032) * (0.85 + 0.15 * Math.sin(t * 290))
  }

  // Gather, shove, then a dense clack as the three towers stop together.
  contact(0.142, 0.14, 936)
  contact(0.166, 0.095, 1420)
  contact(0.192, 0.073, 1120)
  contact(0.241, 0.1, 290, true)
  for (const at of [0.276, 0.297, 0.343, 0.387, 0.428, 0.456]) contact(at, 0.044, 850 + noise() * 1150)
  contact(0.512, 0.33, 146, true)
  contact(0.527, 0.21, 314, true)
  for (const at of [0.493, 0.507, 0.516, 0.532, 0.542, 0.567, 0.589, 0.616, 0.663]) {
    contact(at, 0.23 - (at - 0.49) * 0.78, 685 + noise() * 930)
  }
  for (const [index, start] of drops.entries()) {
    const pitch = [1080, 1430, 895][index]
    const landing = start + flight * 0.45
    contact(landing, 0.11, 256, true)
    contact(landing + 0.002, 0.15, pitch)
    contact(start + flight * 0.76, 0.063, pitch * 1.12)
    contact(start + flight, 0.031, pitch * 0.91)
  }
  // Short, diffuse reflections give the impacts a little room without a long tail.
  const early = Math.round(rate * 0.009)
  const late = Math.round(rate * 0.023)
  for (let i = 0; i < samples.length; i++) {
    if (i >= early) samples[i] += samples[i - early] * 0.19
    if (i >= late) samples[i] -= samples[i - late] * 0.12
    samples[i] = 0.78 * Math.tanh(1.55 * samples[i])
  }
  return samples
}
