import { runtimeBytes, modelBytes } from './sizes.js'

// Basic Pitch 1.0.1 framing (inference.ts). Anchor each window to its actual
// sample position so fractional hop errors do not accumulate on long files.
const RATE = 22050
const WINDOW = 2 * RATE - 256
const PAD = 15 * 256
const STEP = WINDOW - 2 * PAD
const FRAMES = 172 - 30
const frameTime = i => (Math.floor(i / FRAMES) * STEP + (i % FRAMES) * 256) / RATE

async function get(url, received) {
  const response = await fetch(url, { mode: 'same-origin', redirect: 'error', credentials: 'omit' })
  if (!response.ok) throw new Error('Model load failed (' + response.status + ')')
  if (!response.body) {
    const bytes = await response.arrayBuffer()
    received(bytes.byteLength)
    return bytes
  }
  const reader = response.body.getReader()
  const chunks = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    length += value.byteLength
    received(value.byteLength)
  }
  const result = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return result.buffer
}

export async function openEngine(url, progress, variant = 'base') {
  if (!Object.hasOwn(runtimeBytes, variant)) throw new Error('Unknown variant')
  const script = new URL('../../vendor/basic-pitch/runtime.' + variant + '.js', import.meta.url)
  const start = performance.now()
  const { openModel, getBackend, outputToNotesPoly } = await import(script.href)
  const imported = performance.now()
  // import() exposes a complete module, never partial chunks. Count it once,
  // using decoded bytes for both script and model even with HTTP compression.
  const entry = performance.getEntriesByName(script.href, 'resource').at(-1)
  const scriptBytes = entry?.decodedBodySize || runtimeBytes[variant]
  const total = scriptBytes + modelBytes
  let loaded = 0
  function received(bytes) {
    loaded += bytes
    if (loaded < total) progress?.(loaded / total, 'download')
  }
  received(scriptBytes)
  const manifest = await get(url, received)
  const json = JSON.parse(new TextDecoder().decode(manifest))
  const shard = 'group1-shard1of1.bin'
  if (json.weightsManifest.length !== 1 || json.weightsManifest[0].paths.join() !== shard) {
    throw new Error('Unexpected Basic Pitch manifest')
  }
  const weights = await get(new URL(shard, url), received)
  const downloaded = performance.now()
  progress?.(1, 'download')
  progress?.(null, 'prepare')
  const { predict, warmup } = await openModel(json, weights)
  const initialized = performance.now()
  if (warmup) await warmup()
  const timings = {
    script: entry?.duration ?? (imported - start),
    scriptIncludesImport: !entry,
    model: downloaded - imported,
    init: initialized - downloaded,
    warmup: warmup ? performance.now() - initialized : 0,
  }
  return {
    scriptBytes, timings,
    modelBytes: manifest.byteLength + weights.byteLength,
    backend: getBackend(),
    run: (samples, cb) => infer(predict, samples, cb, outputToNotesPoly),
  }
}

export function infer(predict, samples, progress, outputToNotesPoly) {
  const notes = []
  const duration = samples.length / RATE
  const input = new Float32Array(WINDOW)
  let frames = [], onsets = [], offset = 0
  // Bound the decoder's energy search and memory. Keep a window on each
  // side of a cut for context, joining sustained notes across the cut.
  const block = 8 * FRAMES
  const active = new Map()
  for (let pos = 0; pos < samples.length; pos += STEP) {
    input.fill(0)
    input.set(samples.subarray(Math.max(0, pos - PAD), pos + STEP + PAD), Math.max(0, PAD - pos))
    const [f, o] = predict(input)
    frames.push(...f.slice(15, -15))
    onsets.push(...o.slice(15, -15))
    const last = pos + STEP >= samples.length
    const first = offset === 0 ? 0 : FRAMES
    if (last || frames.length >= first + block + FRAMES) {
      const end = last ? frames.length : first + block
      // A higher sustain floor suppresses weak harmonics. Require at least
      // eight frames (~93 ms), still shorter than a sixteenth at 120 bpm.
      const events = outputToNotesPoly(frames, onsets, 0.5, 0.4, 7)
      events.sort((a, b) => a.startFrame - b.startFrame || a.pitchMidi - b.pitchMidi)
      for (const { startFrame, durationFrames, amplitude, pitchMidi } of events) {
        const stop = Math.min(end, startFrame + durationFrames)
        if (stop <= first || startFrame >= end) continue
        const startSec = frameTime(offset + Math.max(first, startFrame))
        const stopSec = Math.min(duration, frameTime(offset + stop))
        if (stopSec <= startSec || !Number.isFinite(amplitude)) continue
        const prev = active.get(pitchMidi)
        if (startFrame < first && prev && Math.abs(prev.startSec + prev.durationSec - startSec) < 1e-6) {
          prev.durationSec = stopSec - prev.startSec
        } else {
          const note = { pitchMidi, startSec, durationSec: stopSec - startSec, amplitude }
          notes.push(note)
          active.set(pitchMidi, note)
        }
      }
      offset += end - FRAMES
      frames = frames.slice(end - FRAMES)
      onsets = onsets.slice(end - FRAMES)
    }
    if (!last) progress?.((pos + STEP) / samples.length)
  }
  return notes
}
