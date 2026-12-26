const defaultModel = new URL('../../vendor/basic-pitch/model/model.json', import.meta.url)
const loads = new Map()

function workerClient(url, variant, progress, invalidate, state) {
  const worker = new Worker(new URL('./inference.worker.js', import.meta.url), { type: 'module' })
  const requests = new Map()
  let seq = 0
  let failure
  worker.onerror = event => stop(new Error(event.message || 'Worker failed'))
  state.cancel = () => stop(new DOMException('Conversion canceled', 'AbortError'))
  function stop(error) {
    failure = error
    invalidate()
    worker.terminate()
    for (const request of requests.values()) request.reject(failure)
    requests.clear()
  }
  worker.onmessage = ({ data }) => {
    const request = requests.get(data.id)
    if (!request) return
    if (data.progress !== undefined) return request.progress?.(data.progress, data.stage)
    requests.delete(data.id)
    if (data.error) request.reject(new Error(data.error))
    else request.resolve(data.value)
  }
  function send(payload, progress) {
    return new Promise((resolve, reject) => {
      if (failure) throw failure
      const id = ++seq
      worker.postMessage({ id, ...payload })
      requests.set(id, { resolve, reject, progress })
    })
  }
  return send({ url, variant }, progress).then(info => ({
    ...info,
    run: (audio, cb) => send({ audio }, cb),
  })).catch(error => {
    worker.terminate()
    throw error
  })
}

// variant is retained for compatibility. Only "base" is supported.
// Downloads report decoded bytes as a fraction. Initialization and warm-up
// have no measurable fraction. run() still reports just a numeric ratio.
export async function loadTranscriber({ modelUrl = defaultModel, onProgress, variant = 'base' } = {}) {
  if (variant !== 'base') throw new Error('Unknown variant')
  const url = new URL(modelUrl, globalThis.location?.href ?? defaultModel)
  if (url.origin !== defaultModel.origin || url.protocol !== defaultModel.protocol ||
      url.username || url.password) throw new Error('Expected a same-origin model')
  const key = JSON.stringify([url.href, variant])
  if (!loads.has(key)) {
    const invalidate = () => { if (loads.get(key) === state) loads.delete(key) }
    const state = { listeners: new Set(), last: [0, 'download'] }
    function report(ratio, stage) {
      state.last = [ratio, stage]
      for (const cb of state.listeners) cb(ratio, stage)
    }
    const loading = typeof Worker === 'function'
      ? workerClient(url.href, variant, report, invalidate, state)
      : import('./engine.js').then(m => m.openEngine(url.href, report, variant))
    state.promise = loading.then(engine => {
      state.last = [1, 'ready']
      return engine
    }, error => {
      invalidate()
      throw error
    })
    loads.set(key, state)
  }
  const state = loads.get(key)
  const listen = (ratio, stage) => {
    // Legacy callbacks expect a number, with 1 reserved for a usable model.
    if (onProgress?.length === 1 && stage !== 'ready' && (ratio === null || ratio === 1)) return
    onProgress?.(ratio, stage)
  }
  // Show the current stage synchronously, including a completed preload.
  const ready = state.last[1] === 'ready'
  listen(...state.last)
  if (!ready) state.listeners.add(listen)
  const engine = await state.promise.finally(() => state.listeners.delete(listen))
  if (!ready) listen(1, 'ready')
  return {
    backend: engine.backend,
    modelBytes: engine.modelBytes,
    scriptBytes: engine.scriptBytes,
    timings: engine.timings,
    async run(mono22050, { onProgress } = {}) {
      if (!(mono22050 instanceof Float32Array)) throw new TypeError('Expected mono Float32Array')
      if (mono22050.length > 300 * 22050) {
        throw Object.assign(new RangeError('Maximum duration is 300 seconds'), { code: 'too_long' })
      }
      onProgress?.(0)
      const notes = await engine.run(mono22050, onProgress)
      onProgress?.(1)
      return notes
    },
  }
}

// The converter has one active request. Terminate even during synchronous
// inference, discarding this variant's shared worker only on cancellation.
export function cancelTranscriber(variant = 'base') {
  loads.get(JSON.stringify([defaultModel.href, variant]))?.cancel?.()
}
