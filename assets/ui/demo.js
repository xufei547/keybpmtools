import { clock } from './values.js'

const demo = document.querySelector('.demo')
const audio = demo.querySelector('audio')
const time = demo.querySelector('#demo-time')
const status = demo.querySelector('[role=status]')
let current, position = 0, request = 0, aligned = true, stall

// Safari can ignore a seek made as soon as the metadata arrives. Keep the shared
// position until the new track has actually caught up with it.
function align() {
  if (aligned) return
  if (audio.currentTime < position - .3) audio.currentTime = position
  else aligned = true
}

function settle() {
  clearTimeout(stall)
  status.textContent = ''
}

function wait() {
  clearTimeout(stall)
  status.textContent = 'Loading…'
  stall = setTimeout(fail, 15000)
}

function draw() {
  time.textContent = clock(position)
  const clip = current?.parentElement.querySelector('rect')
  if (clip) clip.setAttribute('width', audio.duration ? 840 * position / audio.duration : 0)
}

function pressed(playing) {
  current.setAttribute('aria-pressed', String(playing))
  current.setAttribute('aria-label', (playing ? 'Pause ' : 'Play ') + current.dataset.track)
}

function update() {
  if (aligned && audio.readyState >= 2 && !audio.seeking && !audio.ended) {
    position = audio.currentTime
    draw()
  }
}

function fail() {
  ++request
  clearTimeout(stall)
  pressed(false)
  audio.pause()
  audio.removeAttribute('src')
  audio.load()
  status.textContent = 'Couldn’t load this track. Try again.'
}

async function select(button) {
  const id = ++request
  if (current) {
    update()
    const pause = current === button && !audio.paused
    audio.pause()
    pressed(false)
    settle()
    if (pause) return
    current.parentElement.querySelector('rect').setAttribute('width', 0)
  }
  // A single media element keeps the user gesture and cannot mix two tracks.
  if (button !== current || !audio.hasAttribute('src')) {
    aligned = position === 0
    audio.src = button.dataset.url
    audio.load()
  }
  current = button
  pressed(true)
  wait()
  try {
    await audio.play()
    if (id === request) settle()
  } catch {
    if (id === request) fail()
  }
}

audio.ontimeupdate = update
audio.onloadedmetadata = audio.oncanplay = audio.onseeked = () => { align(); draw() }
audio.onwaiting = () => { if (!audio.paused) wait() }
audio.onplaying = () => { if (!audio.paused) settle() }
audio.onerror = () => { if (audio.error && current) fail() }
audio.onended = () => {
  if (!audio.ended) return
  ++request
  position = audio.currentTime = 0
  pressed(false)
  draw()
  settle()
}
for (const button of demo.querySelectorAll('[data-track]')) {
  button.onclick = () => select(button)
  button.hidden = false
}
