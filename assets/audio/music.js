const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const mod12 = n => ((n % 12) + 12) % 12

function pitchClass(note) {
  const match = /^([A-G])([#b♯♭]?)$/i.exec(note)
  if (!match) throw RangeError('note name')
  const offset = { '': 0, '#': 1, '♯': 1, b: -1, '♭': -1 }[match[2]]
  return names.indexOf(match[1].toUpperCase()) + offset
}

export function noteToMidi(note) {
  const parts = /^([A-Ga-g][#b♯♭]?)(-?\d+)$/.exec(note)
  if (!parts) throw RangeError('note name')
  return checkedMidi((Number(parts[2]) + 1) * 12 + pitchClass(parts[1]))
}

function checkedMidi(n) {
  if (!Number.isInteger(n) || n < 0 || n > 127) throw RangeError('MIDI number')
  return n
}

export function midiToNote(n) {
  return names[checkedMidi(n) % 12] + (Math.floor(n / 12) - 1)
}

// Indexed by chromatic pitch class starting at C, major then minor.
const wheel = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1]
export const keys = ['major', 'minor'].flatMap(mode => names.map((tonic, i) => ({
  tonic, mode, name: tonic + ' ' + mode,
  camelot: mode === 'major' ? wheel[i] + 'B' : wheel[mod12(i + 3)] + 'A'
})))

function lookup(i, mode) {
  return keys[mod12(i) + (mode === 'minor' ? 12 : 0)]
}

function label({ name, camelot }) { return { name, camelot } }

export function describeKey(first, next, strength) {
  const root = pitchClass(first.tonic)
  const minor = first.mode === 'minor'
  const relative = lookup(root + (minor ? 3 : 9), minor ? 'major' : 'minor')
  const interval = mod12(pitchClass(next.tonic) - root)
  let relation = 'other'
  if (next.name === relative.name) relation = 'relative'
  else if (!interval) relation = 'parallel'
  else if (next.mode === first.mode && interval === 7) relation = 'dominant'
  else if (next.mode === first.mode && interval === 5) relation = 'subdominant'
  return { ...first, relative: label(relative), second: { ...label(next), relation }, strength }
}

export function transposeKey(key, semitones) {
  const steps = Math.round(semitones)
  const shift = ({ tonic, mode }) => lookup(pitchClass(tonic) + steps, mode)
  const first = shift(key)
  if (!key.second) return { ...first }
  const [tonic, mode] = key.second.name.split(' ')
  return describeKey(first, shift({ tonic, mode }), key.strength)
}
