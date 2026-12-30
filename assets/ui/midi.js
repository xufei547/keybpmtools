import { $, start, show, progress, announce, analyze, download, options, track } from './common.js'
import { clock, fileName, bpmText, rollTicks } from './values.js'
import { selection, transport } from './player.js'
import { toMono, resample } from '../audio/decode.js'
import { midiToNote } from '../audio/music.js'
import { loadTranscriber, cancelTranscriber } from '../transcribe/transcribe.js'
import { notesToMidi } from '../transcribe/midi.js'
import { createNotePlayer } from '../transcribe/synth.js'

const limit = options.limits.transcribe_seconds
// Share the loader's cached worker with the confirmation step. A failed
// speculative request stays silent until the visitor confirms this file.
function prepare(signal) {
  const state = { failed: false }
  // Only a pending load belongs to this file. Keep the idle model for
  // subsequent files. Once conversion starts, ready() owns cancellation.
  const stop = () => cancelTranscriber()
  signal.addEventListener('abort', stop, { once: true })
  loadTranscriber().catch(() => { state.failed = !signal.aborted })
    .finally(() => signal.removeEventListener('abort', stop))
  return state
}

function roll(notes, duration) {
  const keys = $('.keys'), grid = $('.notes svg')
  const low = notes.reduce((n, e) => Math.min(n, e.pitchMidi), 127)
  const high = Math.max(low + 12, notes.reduce((n, e) => Math.max(n, e.pitchMidi), 0))
  const h = 156 / (high - low + 1)
  const y = n => (high - n) * h
  const x = t => 840 * t / duration
  grid.replaceChildren()
  keys.replaceChildren()
  grid.setAttribute('aria-label', 'Piano roll with ' + notes.length + ' notes. Time runs from left to right.')
  function add(parent, tag, attrs) {
    const node = document.createElementNS(grid.namespaceURI, tag)
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
    parent.append(node)
    return node
  }
  let label = -16
  for (let n = high; n >= low; n--) {
    const note = midiToNote(n)
    const black = note.includes('#')
    add(keys, 'rect', { y: y(n), width: black ? 28 : 52, height: black ? h : 1,
      fill: black ? 'var(--screen)' : 'var(--wave)' })
    if (black) add(grid, 'rect', { y: y(n), width: 840, height: h, fill: 'var(--screen)' })
    if (!black && y(n) - label >= 15 && (h >= 8 || note.startsWith('C'))) {
      label = y(n)
      add(keys, 'text', { x: 32, y: Math.min(153, Math.max(11, label + h / 2 + 4)) }).textContent = note
    }
  }
  const scale = $('.roll .scale svg')
  scale.replaceChildren()
  for (const time of rollTicks(duration)) {
    add(grid, 'path', { d: 'M' + x(time) + ' 0v156', stroke: 'var(--rule)' })
    add(scale, 'text', { x: 100 * time / duration + '%', y: 12 }).textContent = clock(time)
  }
  const events = add(grid, 'g', { class: 'events', fill: 'var(--signal)' })
  for (const note of notes) {
    const width = Math.max(1, x(note.durationSec))
    add(events, 'rect', { x: Math.min(x(note.startSec), 840 - width), y: y(note.pitchMidi) + h * .08,
      width, height: h * .84, rx: Math.min(2, h / 4) })
  }
}

function preview(notes, bpm, name, signal) {
  const duration = notes.reduce((end, n) => Math.max(end, n.startSec + n.durationSec), 0)
  const count = notes.length + (notes.length === 1 ? ' note' : ' notes')
  const tempo = bpmText(bpm) + ' BPM'
  $('.roll .status-title').textContent = count
  $('.roll .time').textContent = tempo
  $('#confirm').hidden = true
  $('#apply').hidden = true
  $('.roll').hidden = $('.preview').hidden = false
  roll(notes, duration)
  const context = new AudioContext()
  const player = createNotePlayer(context, notes)
  transport(duration, { ...player,
    async play() { await context.resume(); if (!signal.aborted) player.play() },
    destroy() { player.pause(); context.close() },
  }, signal)
  const save = $('#save')
  const filename = fileName(name, 'mid')
  $('#save .status-title').textContent = filename
  $('#save .hint').textContent = count + ' · ' + tempo + ' · 1 track'
  $('#midi').onclick = () => save.showModal()
  $('#save .solid').onclick = () => download(notesToMidi(notes, { bpm }), 'audio/midi', filename)
  show('result', count + ', ' + tempo)
}

function ready({ file, sample, audio, signal, fail, preparation }) {
  let range, task, playback, reported
  function cancel() {
    if (task) {
      task.abort()
      cancelTranscriber()
      task = null
    }
    playback?.abort()
  }
  signal.addEventListener('abort', cancel, { once: true })
  function confirm() {
    $('.roll').hidden = $('.preview').hidden = true
    $('#confirm').hidden = false
    show('result', 'Confirm the selection to start conversion')
    $('#convert').focus({ preventScroll: true })
  }
  selection(audio.duration, limit, (value, changed) => {
    range = value
    const tooLong = range.end - range.start > limit + 1e-8
    $('#convert').disabled = $('#apply').disabled = tooLong
    $('#confirm .status-title').textContent = tooLong ? 'Select a shorter passage'
      : audio.duration > limit ? 'Choose up to ' + limit / 60 + ' minutes' : 'Choose a passage'
    if (changed && !$('.roll').hidden) {
      $('#apply').hidden = false
      announce('Use selection to update the notes.')
    }
  })
  async function convert() {
    if (preparation.failed) return fail('model')
    cancel()
    task = new AbortController()
    const current = task.signal
    $('#stop').onclick = () => { cancel(); confirm() }
    show('busy')
    const { sampleRate, channels } = audio
    const mono = toMono(channels.map(channel =>
      channel.subarray(Math.round(range.start * sampleRate), Math.round(range.end * sampleRate))))
    const input = resample(mono, sampleRate, 22050).subarray(0, limit * 22050)
    const tempo = analyze(mono, sampleRate, current).then(data => data.tempo.bpm).catch(() => null)
    let model
    try {
      model = await loadTranscriber({ onProgress(ratio, stage) {
        if (current.aborted) return
        if (stage === 'download') progress('Loading note detector…', 'Downloading', ratio)
        if (stage === 'prepare') progress('Preparing…', '', null,
          'First run can take up to 30 seconds while your browser gets ready.')
        if (stage === 'ready') progress('Finding notes…', 'Analyzing selection', 0)
      } })
      if (current.aborted) return
      const notes = await model.run(input, { onProgress(ratio) {
        if (!current.aborted) progress('Finding notes…', 'Analyzing selection', ratio)
      } })
      if (current.aborted) return
      progress('Checking tempo…', '', null)
      const bpm = await tempo || options.fallback
      if (current.aborted) return
      task = null
      if (!notes.length) return fail('no_notes')
      playback = new AbortController()
      preview(notes, bpm, file.name, playback.signal)
      if (!sample && !reported) { reported = true; track('file_result') }
    } catch {
      if (!current.aborted) fail(model ? 'failed' : 'model')
    }
  }
  $('#convert').onclick = $('#apply').onclick = convert
  if (sample) return convert()
  confirm()
  return 'later'
}

start(ready, undefined, prepare)
