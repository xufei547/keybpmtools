import { $, announce } from './common.js'
import { clock, interval } from './values.js'

export function transport(duration, player, signal) {
  const button = $('.play'), seek = $('.seek')
  const notes = button.querySelector('span')
  const elapsed = $('#elapsed'), played = $('#played rect')
  let playing = false
  function status(value) {
    playing = value
    button.setAttribute('aria-pressed', value)
    const action = value ? 'Pause' : 'Play'
    if (notes) notes.textContent = action + ' notes'
    else button.setAttribute('aria-label', action + ' audio')
  }
  function update(time) {
    if (signal.aborted) return
    seek.value = time
    seek.setAttribute('aria-valuetext', clock(time) + ' of ' + clock(duration))
    if (elapsed) elapsed.textContent = clock(time)
    if (played) played.setAttribute('width', 840 * time / duration)
    if (time >= duration) status(false)
  }
  seek.max = duration
  seek.step = duration >= 20 ? 0.1 : 0.01
  status(false)
  update(0)
  player.onTime(update)
  player.onEnded?.(() => status(false))
  button.onclick = async () => {
    status(!playing)
    try {
      if (playing) await player.play()
      else await player.pause()
    } catch {
      if (!signal.aborted) {
        status(false)
        announce('Playback failed. Try another recording.')
      }
    }
  }
  seek.oninput = () => {
    const time = seek.valueAsNumber
    update(time)
    player.seek(time)
  }
  signal.addEventListener('abort', () => {
    player.destroy?.()
    button.onclick = seek.oninput = null
  }, { once: true })
}

export function selection(duration, limit, change) {
  const start = $('#start'), end = $('#end')
  const scope = $('.scope'), clip = $('#window rect')
  const step = duration >= 20 ? .1 : .01
  const ticks = Math.ceil(duration / step)
  for (const input of [start, end]) {
    input.max = ticks * step
    input.step = step
    input.oninput = () => draw(input.id)
  }
  $('.scope .scale > span:last-child').textContent = clock(duration)
  start.value = 0
  end.value = duration > limit ? limit : ticks * step
  function draw(edge) {
    const value = input => input.valueAsNumber >= ticks * step - 1e-8 ? duration : input.valueAsNumber
    const range = interval(value(start), value(end), duration, edge, limit, step)
    for (const input of [start, end]) {
      const time = range[input.id]
      input.value = time === duration ? ticks * step : time
      input.setAttribute('aria-valuetext', time.toFixed(2) + ' seconds')
      scope.style.setProperty('--' + input.id, 100 * time / duration + '%')
    }
    clip.setAttribute('x', 840 * range.start / duration)
    clip.setAttribute('width', 840 * (range.end - range.start) / duration)
    $('#interval').textContent = clock(range.start) + ' – ' + clock(range.end)
    change(range, !!edge)
  }
  draw()
}
