import { $, start, show, announce, analyze, download } from './common.js'
import { selection, transport } from './player.js'
import { clock, wavName, percent, bpmText } from './values.js'
import { toMono } from '../audio/decode.js'
import { transposeKey } from '../audio/music.js'
import { createStretchPlayer } from '../audio/stretch.js'

function exportsFor(audio, name, signal, settings) {
  let worker
  const button = $('#wav'), row = $('.render')
  function stop() {
    worker?.terminate()
    worker = null
    row.hidden = true
    button.disabled = false
  }
  stop()
  signal.addEventListener('abort', stop, { once: true })
  $('#cancel').onclick = () => { stop(); button.focus(); announce('Export canceled') }
  button.onclick = () => {
    const snapshot = settings()
    const task = worker = new Worker(new URL('./export.worker.js', import.meta.url), { type: 'module' })
    function update(ratio) {
      const n = percent(ratio)
      $('.render .hint').textContent = 'Preparing WAV · ' + n + '%'
      $('.render .progress').setAttribute('aria-valuenow', n)
      $('.render rect').setAttribute('width', n)
    }
    function failed() {
      if (task !== worker) return
      stop()
      $('.render .hint').textContent = 'Export failed. Try a shorter loop.'
      row.hidden = false
      $('#cancel').hidden = $('.render svg').hidden = true
    }
    update(0)
    button.disabled = true
    row.hidden = $('#cancel').hidden = $('.render svg').hidden = false
    $('#cancel').focus({ preventScroll: true })
    task.onerror = failed
    task.onmessage = ({ data }) => {
      if (task !== worker) return
      if (data.failed) return failed()
      if (!data.bytes) return update(data.ratio)
      stop()
      download(data.bytes, 'audio/wav', wavName(name, snapshot))
      announce('WAV ready')
      button.focus({ preventScroll: true })
    }
    try {
      task.postMessage({ audio, settings: snapshot })
    } catch { failed() }
  }
}

start(({ audio, file, signal }) => {
  const pitch = $('#pitch'), speed = $('#speed'), toggle = $('.switch')
  let analysis, range, loop = false, player, context, position = 0, playing = false
  const settings = () => ({ semitones: pitch.valueAsNumber, speed: speed.valueAsNumber,
    range: $('select').selectedIndex === 0 ? range : null })
  $('#length').textContent = clock(audio.duration)
  toggle.setAttribute('aria-checked', false)
  $('select').selectedIndex = 1
  selection(audio.duration, audio.duration, value => {
    range = value
    if (loop) player?.setLoop(range)
  })
  toggle.onclick = () => {
    loop = !loop
    toggle.setAttribute('aria-checked', loop)
    player?.setLoop(loop ? range : null)
  }
  function readings() {
    const { key, tempo } = analysis || {}
    const keyRow = $('.changes div'), bpmRow = $('.changes div:last-child')
    keyRow.hidden = !key?.name
    bpmRow.hidden = !tempo?.bpm
    $('.changes').hidden = keyRow.hidden && bpmRow.hidden
    if (key?.name) {
      keyRow.querySelector('span').textContent = key.name
      $('#new-key').textContent = transposeKey(key, pitch.valueAsNumber).name
    }
    if (tempo?.bpm) {
      bpmRow.querySelector('span').textContent = bpmText(tempo.bpm)
      $('#new-bpm').textContent = bpmText(tempo.bpm * speed.valueAsNumber)
    }
  }
  function adjust(input, value) {
    input.value = value
    const n = input.valueAsNumber
    input.style.setProperty('--position', 100 * (n - input.min) / (input.max - input.min) + '%')
    if (input === pitch) {
      $('#steps').textContent = (n > 0 ? '+' : '') + n + (Math.abs(n) === 1 ? ' semitone' : ' semitones')
      player?.setSemitones(n)
    } else {
      $('#multiplier').textContent = n.toFixed(2) + '×'
      player?.setSpeed(n)
    }
    readings()
  }
  for (const input of [pitch, speed]) {
    input.oninput = () => adjust(input, input.value)
    const reset = () => adjust(input, input === pitch ? 0 : 1)
    $('#reset-' + input.id).onclick = reset
    reset()
  }
  $('#down').onclick = () => adjust(pitch, pitch.valueAsNumber - 1)
  $('#up').onclick = () => adjust(pitch, pitch.valueAsNumber + 1)

  // First play is a user gesture even on browsers that suspend new contexts.
  let initializing, onTime, onEnded
  transport(audio.duration, {
    onTime(cb) { onTime = cb },
    onEnded(cb) { onEnded = cb },
    async play() {
      playing = true
      if (player) return player.play()
      if (initializing) return
      initializing = true
      try {
        context = new AudioContext()
        await context.resume()
        if (signal.aborted) return
        player = await createStretchPlayer(context, audio)
        if (signal.aborted) return player.destroy()
        player.onTime(onTime)
        player.onEnded(onEnded)
        player.seek(position)
        player.setLoop(loop ? range : null)
        player.setSemitones(pitch.valueAsNumber)
        player.setSpeed(speed.valueAsNumber)
        if (playing) await player.play()
      } finally { initializing = false }
    },
    pause() { playing = false; return player?.pause() },
    seek(time) { position = time; player?.seek(time) },
    destroy() { player?.destroy(); context?.close() },
  }, signal)
  exportsFor(audio, file.name, signal, settings)
  show('result', 'Recording ready')
  analyze(toMono(audio.channels), audio.sampleRate, signal).then(data => {
    if (signal.aborted) return
    analysis = data
    readings()
  }).catch(() => { /* Estimation is optional for playback and export. */ })
})
