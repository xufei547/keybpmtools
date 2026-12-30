import { $, analyze, download, progress, show, start } from './common.js'
import { handoff } from './finder.js'
import { transport } from './player.js'
import { clock, fileName } from './values.js'
import { timeline, byDuration, currentIndex, keyLabel, stamp, chordText } from './chord-values.js'

function metadata(key, tempo, name, sample) {
  const info = $('#chord-info')
  const [label, dot, beat] = info.children
  const link = label.querySelector('a')
  info.hidden = !key && !tempo
  label.hidden = !key
  dot.hidden = !key || !tempo
  link.textContent = keyLabel(key)
  handoff(link, { name, sample, key, tempo })
  beat.textContent = tempo ? tempo.bpm + ' BPM' : ''
}

function practice(file, duration, signal, { segments, key, tempo }) {
  const strip = $('#chord-line'), list = $('#chord-list')
  const capo = $('#capo')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const url = URL.createObjectURL(file)
  const audio = new Audio(url)
  let line, current, frame, update, held = false, resume = 0, pending = false
  const listen = (el, type, cb) => el.addEventListener(type, cb, { signal })
  // Leave the strip alone during a swipe, momentum scrolling or keyboard browsing.
  function defer() { resume = performance.now() + 1800 }
  listen(strip, 'wheel', defer)
  listen(strip, 'pointerdown', () => { held = true })
  listen(strip, 'touchstart', () => { held = true })
  for (const type of ['pointerup', 'pointercancel', 'touchend', 'touchcancel']) {
    listen(window, type, () => {
      if (held) defer()
      held = false
    })
  }
  listen(strip, 'touchmove', defer)
  let tabStop
  function setTabStop(cell) {
    if (tabStop) tabStop.tabIndex = -1
    tabStop = cell
    cell.tabIndex = 0
  }
  listen(strip, 'focusin', event => setTabStop(event.target))
  listen(strip, 'focusout', event => {
    if (!strip.contains(event.relatedTarget)) setTabStop(strip.children[current])
  })
  listen(strip, 'keydown', event => {
    let next
    switch (event.key) {
      case 'ArrowLeft': next = event.target.previousElementSibling; break
      case 'ArrowRight': next = event.target.nextElementSibling; break
      case 'Home': next = strip.firstElementChild; break
      case 'End': next = strip.lastElementChild; break
      default: return // Native buttons handle Enter and Space.
    }
    event.preventDefault()
    defer()
    next?.focus()
  })
  function follow(cell) {
    const left = cell.offsetLeft, right = left + cell.offsetWidth
    if (left >= strip.scrollLeft && right <= strip.scrollLeft + strip.clientWidth) return
    strip.scrollTo({ left: left - (strip.clientWidth - cell.offsetWidth) * .3, behavior: reduced.matches ? 'instant' : 'smooth' })
  }
  function highlight(time) {
    const i = currentIndex(line, time)
    if (i === current) {
      if (pending && !held && performance.now() >= resume) {
        pending = false
        follow(strip.children[i])
      }
      return
    }
    strip.children[current]?.removeAttribute('aria-current')
    current = i
    const cell = strip.children[i]
    // Playback must not move the keyboard focus or create a second Tab stop.
    if (!strip.contains(document.activeElement)) setTabStop(cell)
    cell.setAttribute('aria-current', 'true')
    $('#current-chord').textContent = line[i].name
    $('#next-chord').textContent = line[i + 1]?.name ?? '—'
    pending = held || performance.now() < resume
    if (!pending) follow(cell)
  }
  function jump(time) {
    resume = 0
    audio.currentTime = time
    update(time)
  }
  function button({ start, end, name }) {
    const el = document.createElement('button')
    el.className = 'button'
    el.textContent = name
    const label = name === '—' ? 'No chord' : name
    el.setAttribute('aria-label', label + ' at ' + stamp(start))
    el.onclick = () => jump(start)
    if (end != null) {
      el.tabIndex = -1
      el.style.setProperty('--seconds', end - start)
    }
    return el
  }
  function render() {
    const fret = Number(capo.value)
    $('#shapes').hidden = !fret
    $('#shapes').textContent = fret ? 'Showing shapes for capo ' + fret : ''
    // The key is what you hear. The names above it are capo shapes.
    $('#chord-info > span').firstChild.data = fret ? 'Estimated key (sounding): ' : 'Estimated key: '
    line = timeline(segments, fret, key)
    const longest = Math.max(...line.map(s => s.end - s.start))
    strip.style.setProperty('--longest', longest)
    strip.replaceChildren(...line.map(button))
    list.replaceChildren(...byDuration(line).map(button))
    current = undefined
    resume = 0
    highlight(audio.currentTime)
  }
  capo.value = '0'
  listen(capo, 'change', render)
  $('#save-chords').onclick = () => download(chordText(line, file.name, capo.value, key, tempo),
    'text/plain;charset=utf-8', fileName(file.name, 'txt'))
  render()

  function tick() {
    if (signal.aborted) return
    highlight(audio.currentTime)
    if (!audio.paused) frame = requestAnimationFrame(tick)
  }
  listen(audio, 'playing', () => { cancelAnimationFrame(frame); tick() })
  listen(audio, 'timeupdate', () => update(audio.currentTime))
  $('.transport > span:last-child').textContent = clock(duration)
  transport(duration, {
    play: () => audio.play(), pause: () => audio.pause(), seek: jump,
    onTime: cb => { update = time => { cb(time); highlight(time) } },
    onEnded: cb => listen(audio, 'ended', cb),
    destroy() {
      cancelAnimationFrame(frame)
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      URL.revokeObjectURL(url)
      strip.replaceChildren()
      list.replaceChildren()
    }
  }, signal)
}

start(async ({ file, sample, audio, signal, toMono, fail }) => {
  const report = ({ stage, ratio }) => progress('Finding chords…', 'Analyzing ' + stage, ratio)
  report({ stage: 'tempo', ratio: 0 })
  const result = await analyze(toMono(audio.channels), audio.sampleRate, signal, report,
    new URL('../audio/chords.worker.js', import.meta.url))
  if (signal.aborted) return
  if (result.type === 'error') return fail(result.error)
  metadata(result.key, result.tempo, file.name, sample)
  show('result', 'Chords ready')
  practice(file, audio.duration, signal, result)
})
