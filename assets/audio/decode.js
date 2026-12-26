function failure(code, cause) {
  return Object.assign(new Error(code, { cause }), { code })
}

export async function decodeFile(file, { maxBytes, maxSeconds }) {
  if (file.size > maxBytes) throw failure('too_large')
  // A browser may supply an empty or generic MIME type for a valid file.
  const type = file.type?.toLowerCase().split(';')[0]
  if (type && !type.startsWith('audio/') &&
      !['application/octet-stream', 'application/ogg', 'application/x-flac'].includes(type)) {
    throw failure('not_audio')
  }
  let context, buffer
  try {
    context = new AudioContext()
    buffer = await context.decodeAudioData(await file.arrayBuffer())
  } catch (error) {
    throw failure('decode_failed', error)
  } finally {
    await context?.close()
  }
  const { sampleRate, duration, numberOfChannels } = buffer
  if (duration > maxSeconds) throw failure('too_long')
  const channels = Array.from({ length: numberOfChannels }, (_, i) => buffer.getChannelData(i))
  return { sampleRate, channels, duration }
}

export function toMono(channels) {
  const mono = new Float32Array(channels[0].length)
  for (const channel of channels) {
    for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / channels.length
  }
  return mono
}

export function resample(mono, fromRate, toRate) {
  if (!(fromRate > 0 && toRate > 0)) throw RangeError('sample rate')
  if (fromRate === toRate) return mono.slice()
  const step = fromRate / toRate
  const result = new Float32Array(Math.round(mono.length / step))
  for (let i = 0; i < result.length; i++) {
    const x = i * step, j = Math.floor(x)
    result[i] = mono[j] + (x - j) * ((mono[j + 1] ?? mono[j]) - mono[j])
  }
  return result
}
