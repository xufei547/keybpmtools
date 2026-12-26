import { processorClass } from '../../vendor/signalsmith-stretch/SignalsmithStretch.mjs'

// Local message endpoint for the vendor processor. Both render paths drive
// its buffer mode with the same frame clock, even after pausing or seeking.
export async function createEngine(sampleRate, channels) {
  const clock = { sampleRate, currentTime: 0 }
  let ready
  const initialized = new Promise(resolve => { ready = resolve })
  const Processor = processorClass(class {
    port = { postMessage: ([id]) => { if (id === 'ready') ready() } }
  }, clock)
  const processor = new Processor({ numberOfOutputs: 1, outputChannelCount: [channels.length] })
  await initialized
  function send(method, arg) {
    processor.port.onmessage({ data: [1, method, arg] })
  }
  send('addBuffers', channels)
  send('setUpdateInterval', Infinity)
  let frame = 0, start = 0
  return {
    setRange(range) {
      // Keep the analysis window from reading audio outside the selection.
      // These are views. The local message endpoint does not detach buffers.
      start = range?.start ?? 0
      send('dropBuffers')
      send('addBuffers', range ? channels.map(c =>
        c.subarray(Math.round(start * sampleRate), Math.round(range.end * sampleRate))) : channels)
    },
    schedule(input, rate, semitones) {
      send('schedule', { active: true, input: input - start, rate, semitones })
    },
    process(output) {
      processor.process([[]], [output], {})
      frame += output[0].length
      clock.currentTime = frame / sampleRate
    },
    reset() { processor.wasmModule._reset() }
  }
}
