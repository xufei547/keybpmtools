import { keys, describeKey } from './music.js'

// Krumhansl–Kessler profiles and Pearson correlation as in Humdrum keycor
// (research/调研.md §二, research/spike/algorithms.cjs).
const profiles = [
  [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
].map(normalize)

function normalize(values) {
  const mean = values.reduce((sum, x) => sum + x, 0) / 12
  const centered = values.map(x => x - mean)
  const length = Math.hypot(...centered)
  if (!(length > 0)) throw Object.assign(Error('no_key'), { code: 'no_key' })
  return centered.map(x => x / length)
}

// In-place radix-2 FFT of one Hann window.
const N = 8192
const cos = Float64Array.from({ length: N }, (_, i) => Math.cos(2 * Math.PI * i / N))
export function spectrum(re, im) {
  im.fill(0)
  for (let i = 1, j = 0; i < N; i++) {
    let mask = N >> 1
    while (j & mask) { j ^= mask; mask >>= 1 }
    j ^= mask
    if (i < j) [re[i], re[j]] = [re[j], re[i]]
  }
  for (let half = 1; half < N; half *= 2) {
    const step = N / (2 * half)
    for (let start = 0; start < N; start += 2 * half) {
      for (let k = 0; k < half; k++) {
        const a = start + k, b = a + half
        const c = cos[k * step], s = cos[k * step + N / 4]
        const x = c * re[b] - s * im[b], y = s * re[b] + c * im[b]
        re[b] = re[a] - x
        im[b] = im[a] - y
        re[a] += x
        im[a] += y
      }
    }
  }
  for (let i = 0; i < N / 2; i++) re[i] = re[i] ** 2 + im[i] ** 2
}

function chroma(samples, sampleRate) {
  const stride = Math.max(1, Math.round(sampleRate / 11025))
  const binHz = sampleRate / stride / N
  const re = new Float64Array(N), im = new Float64Array(N)
  const histogram = Array(12).fill(0)
  const width = Math.min(N, Math.floor(samples.length / stride))
  const hop = Math.max(N * stride / 2, Math.ceil(samples.length / 600))
  for (let start = 0; start + width * stride <= samples.length; start += hop) {
    for (let i = 0, j = start; i < width; i++) {
      let sum = 0
      for (let k = 0; k < stride; k++) sum += samples[j++]
      re[i] = sum / stride * (1 - cos[Math.floor(i * N / width)])
    }
    re.fill(0, width)
    spectrum(re, im)
    // Interpolate each peak between FFT bins before folding octaves.
    for (let k = Math.ceil(50 / binHz); k < N / 2 - 1 && k * binHz < 2100; k++) {
      const l = re[k - 1], p = re[k], r = re[k + 1]
      if (p <= l || p <= r) continue
      const offset = 0.5 * (l - r) / (l + r - 2 * p)
      const midi = Math.round(69 + 12 * Math.log2((k + offset) * binHz / 440))
      histogram[midi % 12] += l + p + r
    }
  }
  return normalize(histogram)
}

export function estimateKey(mono, sampleRate) {
  const hist = chroma(mono, sampleRate)
  const ranked = keys.map((key, i) => {
    const template = profiles[Math.floor(i / 12)]
    const score = template.reduce((sum, v, j) => sum + v * hist[(i + j) % 12], 0)
    return { key, score }
  }).sort((a, b) => b.score - a.score)
  const [first, second] = ranked
  // A lead under 0.1 Pearson units is treated as ambiguous (no probability).
  return describeKey(first.key, second.key, first.score - second.score >= 0.1 ? 'clear' : 'mixed')
}
