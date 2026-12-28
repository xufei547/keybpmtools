import { $ } from './common.js'
import { finder, handoff } from './finder.js'
import { renderKey, renderTempo } from './readings.js'

finder('home', data => {
  const { key, tempo } = data
  for (const link of document.querySelectorAll('[data-result]')) {
    handoff(link, data[link.dataset.result] ? data : null)
    // Tapping still helps without a tempo. Comparing keys does not without a key.
    link.hidden = link.dataset.result === 'key' && !key
  }

  $('#missing-key').hidden = !!key
  $('.keyboard').toggleAttribute('hidden', !key)
  $('.metadata').hidden = $('.comparison').hidden = !key
  if (!key) $('.reading .key').textContent = '—'

  $('#missing-tempo').hidden = !!tempo
  $('.reading .dial').toggleAttribute('hidden', !tempo)
  $('.choices').hidden = $('.suffix').hidden = !tempo
  if (!tempo) $('#tempo').textContent = '—'

  const pitch = key ? renderKey(key) : 'No clear key found'
  const beat = tempo ? renderTempo(tempo) : 'No steady beat found'
  return pitch + '. ' + beat
})
