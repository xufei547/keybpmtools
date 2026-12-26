import { $ } from './common.js'
import { finder } from './finder.js'
import { createTapTempo } from '../audio/tap.js'
import { clamp, bpmText, acceptTap } from './values.js'

finder('bpm', ({ bpm, candidates }) => {
  const buttons = [...document.querySelectorAll('.choice')]
  function select(value, choice) {
    const arc = clamp(value - 40, 0, 160)
    $('#tempo').textContent = bpmText(value)
    $('#arc').setAttribute('stroke-dasharray', arc + ' 160')
    $('#hand').setAttribute('transform', 'rotate(' + (arc * 180 / 160 - 90) + ')')
    buttons.forEach(button => button.setAttribute('aria-pressed', choice === button))
  }
  buttons.forEach((button, i) => {
    const option = candidates.find(c => c.label === ['half', 'double'][i])
    button.hidden = !option
    if (!option) return
    button.querySelector('b').textContent = bpmText(option.bpm)
    button.onclick = () => button.getAttribute('aria-pressed') === 'true' ? select(bpm) : select(option.bpm, button)
  })
  select(bpm)
  return 'Track tempo ' + bpmText(bpm) + ' BPM'
})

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
