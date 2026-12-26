export function encodeWav(channels, sampleRate) {
  const count = channels.length, frames = channels[0]?.length
  const bytes = frames * count * 2
  if (!count || bytes > 0xffffffff - 36 || channels.some(c => c.length !== frames)) {
    throw RangeError('WAV size')
  }
  const data = new Uint8Array(44 + bytes)
  const view = new DataView(data.buffer)
  const tag = (offset, s) => data.set(Array.from(s, c => c.charCodeAt(0)), offset)
  tag(0, 'RIFF')
  view.setUint32(4, 36 + bytes, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, count, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * count * 2, true)
  view.setUint16(32, count * 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, bytes, true)
  for (let i = 0, offset = 44; i < frames; i++) {
    for (let c = 0; c < count; c++, offset += 2) {
      const pcm = Math.max(-32768, Math.min(32767, Math.round(channels[c][i] * 32768)))
      view.setInt16(offset, pcm, true)
    }
  }
  return data
}

// Only the canonical 44-byte header written above.
export function decodeWavForTest(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const sampleRate = view.getUint32(24, true), count = view.getUint16(22, true)
  const frames = view.getUint32(40, true) / (2 * count)
  const channels = Array.from({ length: count }, (_, c) =>
    Float32Array.from({ length: frames }, (_, i) => view.getInt16(44 + 2 * (i * count + c), true) / 32768))
  return { sampleRate, channels }
}
