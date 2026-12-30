import { noteToMidi } from '../audio/music.js'
import { clock } from './values.js'

const sharps = 'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')
const flats = 'C D♭ D E♭ E F G♭ G A♭ A B♭ B'.split(' ')
const pitch = name => noteToMidi(name + '4') % 12

// Use the signature of the transposed relative major for the shapes.
// Prefer common flat spellings for chromatic major chords.
export function shape(chord, capo, key) {
  if (chord === 'N') return '—'
  const [, root, suffix] = /^([A-G][b#♭♯]?)(.*)$/.exec(chord)
  const index = (pitch(root) + 12 - capo) % 12
  const major = key ? (pitch(key.tonic) + (key.mode === 'minor' ? 3 : 0) + 12 - capo) % 12 : 0
  const sharpKey = [7, 2, 9, 4, 11, 6].includes(major)
  const minor = suffix === 'm' || suffix === 'm7'
  const useSharp = (sharpKey && (minor || index === 1 || index === 6)) ||
    (major === 0 && (index === 6 || (minor && index === 1)))
  return (useSharp ? sharps : flats)[index] + suffix
}

export function keyLabel(key) {
  if (!key) return ''
  const suffix = key.mode === 'minor' ? 'm' : ''
  return shape(key.tonic + suffix, 0, key).replace(/m$/, '') + ' ' + key.mode
}

// Sevenths are not shown: they failed the held-out accuracy check.
export function timeline(segments, capo, key) {
  const result = []
  for (const segment of segments) {
    const name = shape(segment.simple, capo, key)
    if (result.at(-1)?.name === name) result.at(-1).end = segment.end
    else result.push({ start: segment.start, end: segment.end, name })
  }
  return result
}

export function currentIndex(line, time) {
  let left = 0, right = line.length
  while (left + 1 < right) {
    const mid = Math.floor((left + right) / 2)
    if (line[mid].start <= time) left = mid
    else right = mid
  }
  return left
}

export function byDuration(line) {
  const totals = new Map()
  for (const { start, end, name } of line) {
    if (name === '—') continue
    if (!totals.has(name)) totals.set(name, { name, start, duration: 0 })
    totals.get(name).duration += end - start
  }
  return [...totals.values()].sort((a, b) => b.duration - a.duration)
}

export function stamp(time) {
  const ticks = Math.round(time * 10)
  return clock(ticks / 10) + '.' + ticks % 10
}

export function chordText(line, name, capo, key, tempo) {
  const header = ['File: ' + name.replace(/[\r\n]/g, ' '), 'Capo: ' + capo,
    (Number(capo) ? 'Key (sounding): ' : 'Key: ') + (keyLabel(key) || '—'), 'BPM: ' + (tempo?.bpm ?? '—')]
  return [...header, '', ...line.map(s => stamp(s.start) + ' ' + s.name), ''].join('\n')
}
