import { estimateTempo } from './bpm.js'
import { estimateKey } from './key.js'

function analyze(fn, mono, sampleRate, fallback) {
  try {
    return fn(mono, sampleRate)
  } catch (e) {
    return { error: e.code || fallback }
  }
}

self.onmessage = ({ data: { type, mono, sampleRate } }) => {
  if (type !== 'analyze') return
  const progress = (stage, ratio) => self.postMessage({ type: 'progress', stage, ratio })
  progress('tempo', 0)
  const tempo = analyze(estimateTempo, mono, sampleRate, 'no_tempo')
  progress('key', 0.5)
  const key = analyze(estimateKey, mono, sampleRate, 'no_key')
  progress('key', 1)
  self.postMessage({ type: 'result', tempo, key })
}
