import { renderStretched } from '../audio/stretch.js'
import { encodeWav } from '../audio/wav.js'

self.onmessage = async ({ data: { audio, settings } }) => {
  try {
    const output = await renderStretched(audio, { ...settings, onProgress: ratio => self.postMessage({ ratio }) })
    const bytes = encodeWav(output.channels, output.sampleRate)
    self.postMessage({ bytes }, [bytes.buffer])
  } catch {
    self.postMessage({ failed: true })
  }
}
