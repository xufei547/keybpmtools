import { createEngine } from './stretch-engine.js'

class StretchProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.playing = false
    this.position = 0
    this.speed = 1
    this.semitones = 0
    this.loop = null
    this.port.onmessage = ({ data }) => this.command(data)
  }

  async command({ type, value, id }) {
    if (type === 'init') {
      this.duration = value[0].length / sampleRate
      this.engine = await createEngine(sampleRate, value)
    } else if (type === 'destroy') {
      this.done = true
      this.engine = null
      return
    } else {
      switch (type) {
        case 'play':
          if (this.position >= this.duration) this.position = 0
          this.playing = true
          break
        case 'pause': this.playing = false; break
        case 'speed': this.speed = value; break
        case 'semitones': this.semitones = value; break
        case 'loop':
          this.loop = value
          this.engine.setRange(value)
          break
        case 'seek': this.position = value; break
      }
      if (this.loop && (this.position < this.loop.start || this.position >= this.loop.end)) {
        this.position = this.loop.start
      }
      if (type === 'seek' || type === 'loop') this.engine.reset()
      this.engine.schedule(this.position, this.speed, this.semitones)
      this.port.postMessage({ type: 'time', value: this.position })
    }
    this.port.postMessage({ type: 'ack', id })
  }

  process(inputs, [output]) {
    if (this.done) return false
    if (!this.playing) return true
    const frames = output[0].length
    const loop = this.loop
    const end = loop?.end ?? this.duration
    // Split a render quantum at a loop boundary, using the same sample
    // rounding as offline export. Web Audio zeroes unused output frames.
    for (let i = 0; i < frames;) {
      const remaining = Math.max(1, Math.round((end - this.position) * sampleRate / this.speed))
      const count = Math.min(remaining, frames - i)
      this.engine.process(count === frames ? output : output.map(c => c.subarray(i, i + count)))
      i += count
      this.position += count * this.speed / sampleRate
      if (count === remaining) {
        this.engine.reset()
        if (!loop) {
          this.position = end
          this.playing = false
          break
        }
        this.position = loop.start
        this.engine.schedule(this.position, this.speed, this.semitones)
      }
    }
    this.untilUpdate = (this.untilUpdate || 0) - frames
    if (this.untilUpdate <= 0 || !this.playing) {
      this.untilUpdate = sampleRate / 30
      this.port.postMessage({ type: 'time', value: this.position })
    }
    if (!this.playing) this.port.postMessage({ type: 'ended' })
    return true
  }
}
registerProcessor('practice-stretch', StretchProcessor)
