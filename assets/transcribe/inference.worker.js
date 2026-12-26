import { openEngine } from './engine.js'

let engine
self.onmessage = async ({ data: { id, url, variant, audio } }) => {
  const progress = (ratio, stage) => self.postMessage({ id, progress: ratio, stage })
  try {
    if (url) {
      engine = await openEngine(url, progress, variant)
      const { backend, modelBytes, scriptBytes, timings } = engine
      self.postMessage({ id, value: { backend, modelBytes, scriptBytes, timings } })
    } else {
      self.postMessage({ id, value: await engine.run(audio, progress) })
    }
  } catch (error) {
    self.postMessage({ id, error: String(error.message || error) })
  }
}
