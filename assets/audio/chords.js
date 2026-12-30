import { spectrum } from './key.js'
import { midiToNote } from './music.js'

const N = 8192, fps = 10, hop = 1 / fps
const states = [4, 3].flatMap(third =>
  Array.from({ length: 12 }, (_, root) => ({
    root, third: (root + third) % 12, fifth: (root + 7) % 12,
    chord: midiToNote(60 + root).slice(0, -1) + (third === 3 ? 'm' : '')
  })))
states.push({ chord: 'N' })

// Average adjacent samples before decimation. Zero-pad the Hann window
// for sub-bin peak estimates, reusing the two buffers for the whole song.
function analyzer(mono, rate) {
  const stride = Math.max(1, Math.round(rate / 8000))
  const bin = rate / stride / N
  const width = Math.round(.36 * rate / stride)
  const window = Float64Array.from({ length: width }, (_, i) =>
    (.5 - .5 * Math.cos(2 * Math.PI * i / width)) / stride)
  const re = new Float64Array(N), im = new Float64Array(N)
  return time => {
    let j = Math.round(time * rate - width * stride / 2)
    for (let i = 0; i < width; i++) {
      let sum = 0
      for (let k = 0; k < stride; k++) sum += mono[j++] ?? 0
      re[i] = sum * window[i]
    }
    re.fill(0, width)
    spectrum(re, im)
    const peaks = []
    let max = 0, energy = 0
    const end = Math.min(N / 2 - 1, Math.floor(2000 / bin))
    for (let i = Math.ceil(45 / bin); i < end; i++) {
      energy += re[i]
      max = Math.max(max, re[i])
    }
    // Flat noise has no prominent narrow peak.
    if (max < 1e-6 || max < .012 * energy) return peaks
    for (let i = Math.ceil(45 / bin); i < end; i++) {
      const l = re[i - 1], p = re[i], r = re[i + 1]
      if (p <= l || p <= r || p < max * .001) continue
      // A steady sinusoid falls to a quarter of peak power at one
      // Hann bin. Reject broad transients and unresolved noise peaks.
      const span = Math.round(N / width)
      if (re[i - span] + re[i + span] > p * .95) continue
      const freq = (i + .5 * (l - r) / (l + r - 2 * p)) * bin
      peaks.push({ midi: 69 + 12 * Math.log2(freq / 440), power: p, share: p / energy })
    }
    return peaks
  }
}

// Circular mean of fractional semitones. Sample across the recording so
// an unpitched intro does not determine tuning.
function tuning(at, duration) {
  let x = 0, y = 0
  const count = Math.min(120, Math.ceil(duration / hop))
  for (let i = 0; i < count; i++) {
    for (const { midi, power } of at((i + .5) * duration / count)) {
      if (midi < 45) continue
      x += Math.cos(2 * Math.PI * midi) * Math.sqrt(power)
      y += Math.sin(2 * Math.PI * midi) * Math.sqrt(power)
    }
  }
  return Math.atan2(y, x) / (2 * Math.PI)
}

// Peaks are sorted low to high. An overtone candidate is at least 6 dB
// down, within 2% (about a third of a semitone) of a harmonic. Allow
// half a semitone of slack when stopping below the first octave.
function partial(peaks, index) {
  const { midi, power } = peaks[index]
  for (let j = 0; j < index; j++) {
    const delta = midi - peaks[j].midi
    if (delta < 11.5) break
    if (peaks[j].power < 4 * power) continue
    const ratio = 2 ** (delta / 12)
    if (Math.abs(ratio - Math.round(ratio)) < .02 * ratio) return true
  }
  return false
}

function features(peaks, offset) {
  const chroma = new Float64Array(12)
  const bass = new Float64Array(12)
  let pitches = 0, upper = 0, concentration = 0
  for (let i = 0; i < peaks.length; i++) {
    const { midi, power, share } = peaks[i]
    const n = Math.round(midi - offset)
    const pitch = n % 12
    const harmonic = partial(peaks, i)
    // Treat a peak as evidence of a note only when it carries appreciable
    // energy of its own. A Hann peak spans about four FFT bins, so .001
    // of the frame in one bin corresponds to roughly -24 dB per tone.
    if (!harmonic && share >= .001) {
      pitches |= 1 << pitch
      // Look for a tone above the low kick range (A2 up) carrying
      // about 1% of frame power before trusting a possible chord.
      if (n >= 45 && share >= .0025) upper |= 1 << pitch
      concentration += share
    }
    // Compress a 1000:1 power ratio to about 4:1. Keep a fifth of likely
    // overtones since another instrument can double that pitch.
    const v = (harmonic ? .2 : 1) * power ** .2 * (1 - 2 * (midi - offset - n) ** 2)
    if (n < 48) bass[pitch] = Math.max(bass[pitch], v)
    // Favor the C3–C5 accompaniment range over bass and exposed leads.
    const weight = n < 48 ? .6 : n > 72 ? .4 : 1
    chroma[pitch] = Math.max(chroma[pitch], v * weight)
  }
  // Clearing the lowest set bit must leave another pitch class. Require
  // roughly a tenth of frame power in tones to reject broad transients.
  const multiple = (pitches & (pitches - 1)) !== 0
  return { chroma, bass, support: concentration > .025 && multiple ? upper : 0 }
}

// Trimmed mean over half a second removes sporadic drums and passing tones.
function scores(context, center) {
  const frames = context.slice(Math.max(0, center - 2), center + 3)
  const trimmed = band => Array.from({ length: 12 }, (_, n) => {
    const values = frames.map(f => f[band][n]).sort((a, b) => a - b)
    return values.slice(1, -1).reduce((s, x) => s + x, 0) / (values.length - 2)
  })
  const chroma = trimmed('chroma'), bass = trimmed('bass')
  const low = Math.hypot(...bass) || 1
  const norm = Math.hypot(...chroma)
  return states.map(({ root, third, fifth }) => {
    if (root == null) return norm ? noChordScore(context) : 1.2
    if (!norm) return 0
    // Small tie-breaker for all three possible bass positions. Root
    // position gains only .075 over an inversion (one matched tone is ~.33).
    return (chroma[root] + chroma[third] + chroma[fifth]) / (norm * Math.sqrt(3))
      + (.1 * bass[root] + .025 * (bass[third] + bass[fifth])) / low
  })
}

// A drum hit can mask a note for several frames. Check for pitch
// support within half a second either side, independently of the shorter
// chord window so this does not smear chord changes.
function noChordScore(context) {
  let seen = 0
  for (const { support } of context) {
    if (seen & support) return 0
    seen |= support
  }
  // .7 falls between the one- and two-tone scores. With no evidence,
  // 1.2 beats even a perfect triad plus its bass bonus.
  return seen ? .7 : 1.2
}

// Uniform change cost: the best predecessor is either the current state
// or the previous overall winner. Only those two choices need storing.
function decode(rows, beats) {
  const previous = new Float64Array(states.length)
  let winner = 0
  // Prefer changes near a detected pulse without forcing off-beat
  // changes onto it. With no reliable beat use the fixed grid alone.
  const pulses = new Set(Array.from(beats || [], t => Math.round(t / hop)))
  const back = rows.map((row, frame) => {
    const from = new Uint8Array(states.length)
    const cost = pulses.has(frame) ? 1.55 : 1.7
    const change = previous[winner] - cost
    const best = winner
    for (let i = 0; i < states.length; i++) {
      from[i] = previous[i] >= change ? i : best
      previous[i] = Math.max(change, previous[i]) + row[i]
      if (i === 0 || previous[i] > previous[winner]) winner = i
    }
    return from
  })
  return back.reverse().map(from => {
    const state = states[winner]
    winner = from[winner]
    return state
  }).reverse()
}

export function estimateChords(mono, sampleRate, { beats, onProgress } = {}) {
  const duration = mono.length / sampleRate
  const none = () => Object.assign(Error('no_chords'), { code: 'no_chords' })
  if (!(duration >= .4 && Number.isFinite(duration))) throw none()
  const at = analyzer(mono, sampleRate)
  const offset = tuning(at, duration)
  const rows = [], buffer = []
  const frames = Math.ceil(duration / hop)
  const radius = fps / 2
  let next = 0
  for (let i = 0; i < frames; i++) {
    if (i % Math.ceil(frames / 100) === 0) onProgress?.(i / frames)
    // Keep only the local context and clip both windows at the ends.
    while (next <= i + radius && next < frames) {
      buffer.push(features(at((next + .5) * hop), offset))
      next++
    }
    rows.push(scores(buffer, Math.min(i, radius)))
    if (i >= radius) buffer.shift()
  }
  const segments = []
  for (const [i, { chord }] of decode(rows, beats).entries()) {
    const start = i / fps
    if (segments.at(-1)?.chord === chord) continue
    if (segments.length) segments.at(-1).end = start
    segments.push({ start, end: duration, chord, simple: chord })
  }
  if (!segments.some(s => s.chord !== 'N')) throw none()
  onProgress?.(1)
  return { segments, tuningCents: offset * 100 }
}
