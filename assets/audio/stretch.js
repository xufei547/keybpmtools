import { resample } from './decode.js'
import { createEngine } from './stretch-engine.js'

const modules = new WeakMap()
function bounded(x, min, max) {
  if (!Number.isFinite(x)) throw RangeError('non-finite parameter')
  return Math.min(max, Math.max(min, x))
}

function segment(range, duration) {
  const start = bounded(range.start, 0, duration)
  const end = bounded(range.end, 0, duration)
  if (end <= start) throw RangeError('empty range')
  return { start, end }
}

export async function createStretchPlayer(audioContext, { sampleRate, channels }) {
  const duration = channels[0].length / sampleRate
  if (!modules.has(audioContext)) {
    modules.set(audioContext, audioContext.audioWorklet.addModule(new URL('./stretch.worklet.js', import.meta.url)))
  }
  await modules.get(audioContext)
  const node = new AudioWorkletNode(audioContext, 'practice-stretch', {
    numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [channels.length]
  })
  let sequence = 0, time, ended, destroyed = false
  const pending = new Map()
  node.port.onmessage = ({ data }) => {
    if (destroyed) return
    if (data.type === 'time') time?.(data.value)
    if (data.type === 'ended') ended?.()
    if (data.type === 'ack') {
      pending.get(data.id)?.resolve()
      pending.delete(data.id)
    }
  }
  function send(type, value, transfer = []) {
    if (destroyed) return
    const id = ++sequence
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      node.port.postMessage({ type, value, id }, transfer)
    })
  }
  function destroy() {
    if (destroyed) return
    destroyed = true
    node.port.postMessage({ type: 'destroy' })
    node.disconnect()
    node.port.close()
    for (const command of pending.values()) command.resolve()
    pending.clear()
    time = ended = null
  }
  node.onprocessorerror = () => {
    for (const command of pending.values()) command.reject(Error('AudioWorklet processor error'))
    destroy()
  }
  const buffers = channels.map(c => resample(c, sampleRate, audioContext.sampleRate))
  await send('init', buffers, buffers.map(c => c.buffer))
  node.connect(audioContext.destination)
  return {
    async play() {
      if (destroyed) return
      if (audioContext.state === 'suspended' && !audioContext.startRendering) await audioContext.resume()
      await send('play')
    },
    pause: () => send('pause'),
    seek: sec => send('seek', bounded(sec, 0, duration)),
    setSemitones: n => send('semitones', bounded(n, -12, 12)),
    setSpeed: x => send('speed', bounded(x, 0.25, 2)),
    setLoop: range => send('loop', range && segment(range, duration)),
    onTime(cb) { time = cb },
    onEnded(cb) { ended = cb },
    destroy
  }
}

export async function renderStretched({ sampleRate, channels }, {
  semitones = 0, speed = 1, range, onProgress
}) {
  speed = bounded(speed, 0.25, 2)
  semitones = bounded(semitones, -12, 12)
  if (range) {
    const { start, end } = segment(range, channels[0].length / sampleRate)
    channels = channels.map(c => c.subarray(Math.round(start * sampleRate), Math.round(end * sampleRate)))
  }
  const length = Math.round(channels[0].length / speed)
  if (!length) throw RangeError('empty range')
  onProgress?.(0)
  const engine = await createEngine(sampleRate, channels)
  engine.schedule(0, speed, semitones)
  const result = channels.map(() => new Float32Array(length))
  let last = performance.now()
  for (let offset = 0; offset < length; offset += 128) {
    engine.process(result.map(c => c.subarray(offset, offset + 128)))
    if ((offset % 8192) === 0 && performance.now() - last > 16) {
      onProgress?.(offset / length)
      await new Promise(resolve => setTimeout(resolve, 0))
      last = performance.now()
    }
  }
  onProgress?.(1)
  return { sampleRate, channels: result }
}
