import { $ } from './common.js'
import { finder } from './finder.js'
import { createTapTempo } from '../audio/tap.js'
import { bpmText, acceptTap } from './values.js'
import { renderTempo } from './readings.js'

finder('bpm', renderTempo)

const tap = createTapTempo()
const marks = document.querySelectorAll('.beats i')
let count = 0, last = -Infinity
function indicate(value) {
  marks.forEach((mark, i) => mark.classList.toggle('on', i < count))
  $('#tapped').textContent = value ? bpmText(value) : '—'
}
function beat(event) {
  const now = performance.now()
  if (!acceptTap(now, last, event.repeat)) return
  count = now - last >= 2000 ? 1 : Math.min(count + 1, marks.length)
  last = now
  indicate(tap.tap(now))
}
$('.tap-pad').onclick = beat
$('#clear').onclick = () => { tap.reset(); last = -Infinity; count = 0; indicate(null) }
document.addEventListener('keydown', event => {
  if (event.code !== 'Space' || event.altKey || event.ctrlKey || event.metaKey) return
  if (event.target === document.body || event.target === $('.unit') || event.target === $('.tap-pad')) {
    event.preventDefault()
    beat(event)
  }
})
