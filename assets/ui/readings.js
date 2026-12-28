import { $ } from './common.js'
import { clamp, bpmText, relationText } from './values.js'

function piano(tonic) {
  const whites = [...'CDEFGAB']
  const svg = $('.keyboard')
  svg.replaceChildren()
  for (const sharp of [false, true]) {
    whites.forEach((note, i) => {
      if (sharp && 'EB'.includes(note)) return
      const active = note + (sharp ? '#' : '') === tonic
      const rect = document.createElementNS(svg.namespaceURI, 'rect')
      rect.setAttribute('x', 25 * i + (sharp ? 16.5 : 0))
      rect.setAttribute('width', sharp ? 15 : 23)
      rect.setAttribute('height', sharp ? 60 : 100)
      rect.setAttribute('rx', 3)
      rect.setAttribute('fill', active ? 'var(--signal)' : sharp ? 'var(--screen)' : 'currentColor')
      svg.append(rect)
      if (!active) return
      const dot = document.createElementNS(svg.namespaceURI, 'circle')
      dot.setAttribute('cx', 25 * i + (sharp ? 24 : 11.5))
      dot.setAttribute('cy', sharp ? 48 : 85)
      dot.setAttribute('r', 4)
      dot.setAttribute('fill', 'var(--screen)')
      svg.append(dot)
    })
  }
}

export function renderKey(key) {
  $('.reading .key').textContent = key.name
  piano(key.tonic)
  $('.metadata b').textContent = key.camelot
  $('.comparison h2').textContent = 'Relative ' + key.relative.name.split(' ')[1]
  document.querySelectorAll('.comparison section').forEach((section, i) => {
    const candidate = i ? key.second : key.relative
    section.querySelector('.row span').textContent = candidate.name
    section.querySelector('.code').textContent = candidate.camelot
  })
  $('.comparison .hint').textContent = relationText(key)
  $('.comparison .note').hidden = key.strength !== 'mixed'
  return 'Estimated key ' + key.name + ', Camelot ' + key.camelot
}

export function renderTempo({ bpm, candidates }) {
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
}
