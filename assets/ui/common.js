import { clock, limitsFor, errorText, percent, waveform } from './values.js'

export const $ = selector => document.querySelector(selector)
export const options = JSON.parse($('.unit').dataset.options)
export const announce = message => { $('#announce').textContent = message }
const tool = $('.unit').dataset.tool

// Named steps for the visit statistics. Only fixed words are sent: the tool,
// sample or own file, and a reason code. Never the file, its name or a measured value.
export function track(name, props) {
  try { if (typeof window.pvuv === 'function') window.pvuv('event', name, { tool, ...props }) } catch {}
}

export function show(id, message) {
  for (const el of document.querySelectorAll('.phase')) el.hidden = el.id !== id
  $('.unit').dataset.state = id
  if (message) announce(message)
  const target = id === 'result' ? $('.unit') : $('#' + id + ' button:not([disabled])')
  if (target && !$('.tap')?.contains(document.activeElement)) target.focus({ preventScroll: true })
}

export function progress(title, label, ratio, hint = '') {
  $('#busy .status-title').textContent = title
  $('#busy .job .hint').textContent = label
  $('#wait').textContent = hint
  const bar = $('#busy .progress')
  bar.setAttribute('aria-label', label || title)
  if (ratio == null) {
    bar.removeAttribute('aria-valuenow')
    $('#busy .percent').textContent = ''
    $('#busy rect').setAttribute('width', 35)
  } else {
    const n = percent(ratio)
    bar.setAttribute('aria-valuenow', n)
    $('#busy .percent').textContent = n + '%'
    $('#busy rect').setAttribute('width', n)
  }
}

export function analyze(mono, sampleRate, signal, report, url = new URL('../audio/analyze.worker.js', import.meta.url)) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(url, { type: 'module' })
    const abort = () => finish(reject, signal.reason)
    function finish(fn, value) {
      signal.removeEventListener('abort', abort)
      worker.terminate()
      fn(value)
    }
    signal.addEventListener('abort', abort)
    worker.onerror = () => finish(reject, new Error('Analysis failed'))
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') report?.(data)
      else finish(resolve, data)
    }
    worker.postMessage({ type: 'analyze', mono, sampleRate }, [mono.buffer])
  })
}

function supported() {
  if (!window.AudioContext || !window.WebAssembly || !window.Worker ||
      !window.AbortSignal?.prototype.throwIfAborted || !window.HTMLDialogElement) return false
  if ($('#pitch') && (!window.AudioWorkletNode || !('audioWorklet' in AudioContext.prototype))) return false
  return new Promise(resolve => {
    const worker = new Worker(new URL('./probe.js', import.meta.url), { type: 'module' })
    worker.onmessage = () => { worker.terminate(); resolve(true) }
    worker.onerror = event => { event.preventDefault(); worker.terminate(); resolve(false) }
  })
}

export async function start(ready, restore, prepare) {
  $('.unit').tabIndex = -1
  const input = $('input[type=file]')
  const modal = $('#replace')
  let job
  const available = Promise.resolve().then(supported).catch(() => false)

  function reset() {
    job?.abort()
    $('#stop').onclick = reset
    show('empty', 'Choose a file')
  }
  async function read(files, sample = false) {
    if ((!sample && !files.length) || !await available) return
    if (sample) track('sample_try')
    modal?.close()
    job?.abort()
    job = new AbortController()
    const { signal } = job
    // Drop closures that can otherwise keep a previous decoded track alive
    // through the next decode, including after an error or cancellation.
    signal.addEventListener('abort', () => {
      for (const el of document.querySelectorAll('#result button, #result input, #save .solid')) {
        if (el.id !== 'change') el.onclick = el.oninput = null
      }
      $('#stop').onclick = reset
    }, { once: true })
    let file = files[0]
    const limits = limitsFor(options.limits, matchMedia('(max-width: 780px) and (pointer: coarse)').matches)
    function fail(code) {
      if (signal.aborted) return
      job.abort()
      track('file_fail', { source: sample ? 'sample' : 'own',
        code: typeof code === 'string' && /^[a-z_]{1,20}$/.test(code) ? code : 'other' })
      const [title, tip] = errorText(code, limits)
      $('#error .status-title').textContent = title
      $('#error .status-title + p').textContent = tip
      $('[data-retry]').hidden = code !== 'sample'
      show('error', title + '. ' + tip)
    }
    if (files.length > 1) return fail('many')
    $('#stop').onclick = reset
    $('.sample-credit').hidden = !sample
    if (sample) {
      const name = $('.unit').dataset.tool === 'midi' ? 'Ode to Joy (sample).mp3' : 'The Merrier (sample).mp3'
      $('#busy .label').textContent = name
      progress('Loading sample…', 'Downloading audio', null)
      show('busy')
      try {
        const response = await fetch(options.sample, { signal })
        if (!response.ok) return fail('sample')
        const data = await response.blob()
        if (signal.aborted) return
        if (!data.size) return fail('sample')
        file = new File([data], name, { type: 'audio/mpeg' })
      } catch {
        return fail('sample')
      }
    }
    $('#busy .label').textContent = file.name
    progress('Reading file…', 'Decoding audio', null)
    show('busy')
    try {
      const preparation = prepare?.(signal)
      const { decodeFile, toMono } = await import('../audio/decode.js')
      if (signal.aborted) return
      const audio = await decodeFile(file, limits)
      if (signal.aborted) return
      $('.file span').textContent = file.name
      $('.file .time').textContent = clock(audio.duration)
      $('#peaks').setAttribute('d', waveform(audio.channels))
      const later = await ready({ file, sample, audio, signal, fail, preparation, toMono })
      if (!sample && later !== 'later' && !signal.aborted) track('file_result')
    } catch (error) {
      fail(sample && error.code === 'decode_failed' ? 'sample' : error.code)
    }
  }
  for (const button of document.querySelectorAll('[data-sample], [data-retry]')) button.onclick = () => read([], true)
  const choose = () => input.click()
  for (const button of document.querySelectorAll('[data-pick]')) button.onclick = choose
  $('#change').onclick = modal ? () => modal.showModal() : choose
  if (modal) $('#close').onclick = () => modal.close()
  input.onchange = () => {
    const files = Array.from(input.files)
    input.value = ''
    read(files)
  }
  document.addEventListener('dragover', event => event.preventDefault())
  document.addEventListener('drop', event => {
    event.preventDefault()
    if (!$('#save')?.open) read(Array.from(event.dataTransfer.files))
  })
  if (!await available) return show('unsupported')
  $('.unit').dataset.state = 'empty'
  restore?.()
}

export function download(bytes, type, name) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([bytes], { type }))
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
