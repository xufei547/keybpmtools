import { $, analyze, progress, show, start } from './common.js'
import { transport } from './player.js'
import { toMono } from '../audio/decode.js'
import { clock, bpmText } from './values.js'

const storageKey = 'practice.result'

function original(file, duration, signal) {
  const url = URL.createObjectURL(file)
  const audio = new Audio(url)
  $('.transport').hidden = false
  $('.transport > span:last-child').textContent = clock(duration)
  transport(duration, {
    play: () => audio.play(),
    pause: () => audio.pause(),
    seek: t => { audio.currentTime = t },
    onTime: cb => { audio.ontimeupdate = () => cb(audio.currentTime) },
    onEnded: cb => { audio.onended = cb },
    destroy() {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
    },
  }, signal)
}

export function finder(tool, render) {
  const tempoPage = tool === 'bpm'
  const link = $('.crosslink')
  function display(data) {
    const { name, tempo, key } = data
    const other = tempoPage ? key.name : tempo.bpm && bpmText(tempo.bpm) + ' BPM'
    link.hidden = !other
    $('.crosslink span').textContent = other || ''
    link.setAttribute('aria-label', (other || '') + '. Open ' + (tempoPage ? 'Key' : 'BPM') + ' Finder')
    link.onclick = () => {
      try {
        sessionStorage.setItem(storageKey, JSON.stringify({ ...data, target: link.pathname }))
      } catch { /* The destination still works with storage disabled. */ }
    }
    $('.file span').textContent = name
    show('result', render(tempoPage ? tempo : key))
  }
  start(async ({ file, audio, signal, fail }) => {
    const title = tempoPage ? 'Finding the beat…' : 'Estimating key…'
    progress(title, 'Analyzing tempo', 0)
    const { key, tempo } = await analyze(toMono(audio.channels), audio.sampleRate, signal,
      ({ stage, ratio }) => progress(title, 'Analyzing ' + stage, ratio))
    if (signal.aborted) return
    const error = (tempoPage ? tempo : key).error
    if (error) return fail(error)
    original(file, audio.duration, signal)
    // Omit beat timestamps and all audio from the navigation handoff.
    display({ name: file.name, key, tempo: { bpm: tempo.bpm, candidates: tempo.candidates } })
  }, () => {
    try {
      const data = JSON.parse(sessionStorage.getItem(storageKey))
      sessionStorage.removeItem(storageKey)
      if (data?.target !== location.pathname) return
      $('.transport').hidden = true
      display(data)
    } catch { /* Unavailable storage or stale results. */ }
  })
}
