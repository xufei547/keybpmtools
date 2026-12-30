import { estimateTempo } from './bpm.js'
import { estimateKey } from './key.js'
import { estimateChords } from './chords.js'

self.onmessage = ({ data: { type, mono, sampleRate } }) => {
  if (type !== 'analyze') return
  const progress = (stage, ratio) => self.postMessage({ type: 'progress', stage, ratio })
  function optional(fn) {
    try { return fn(mono, sampleRate) } catch { return null }
  }
  progress('tempo', 0)
  const tempo = optional(estimateTempo)
  progress('key', .3)
  const key = optional(estimateKey)
  try {
    const result = estimateChords(mono, sampleRate, {
      beats: tempo?.beats, onProgress: ratio => progress('chords', .4 + .6 * ratio)
    })
    self.postMessage({ type: 'result', ...result, key,
      tempo: tempo && { bpm: tempo.bpm, candidates: tempo.candidates } })
  } catch (e) {
    self.postMessage({ type: 'error', error: e.code })
  }
}
