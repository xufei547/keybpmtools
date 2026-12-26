// SMF format 0. Quantize absolute boundaries once, so rounding never drifts.
const PPQ = 960
const channels = Array.from({ length: 16 }, (_, i) => i).filter(i => i !== 9)

function delta(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0x0fffffff) throw RangeError('MIDI delta')
  const bytes = [value & 127]
  while ((value >>>= 7)) bytes.unshift(128 | (value & 127))
  return bytes
}

export function notesToMidi(notes, { bpm = 120 } = {}) {
  const tempo = Math.round(60e6 / bpm)
  if (!Number.isInteger(tempo) || tempo < 1 || tempo > 0xffffff) throw RangeError('MIDI tempo')
  const ticks = sec => Math.round(sec * PPQ * 1e6 / tempo)
  const events = []
  for (const { pitchMidi, startSec, durationSec, amplitude } of notes) {
    if (!Number.isInteger(pitchMidi) || pitchMidi < 0 || pitchMidi > 127 ||
        !(startSec >= 0 && durationSec > 0) || !Number.isFinite(startSec + durationSec) ||
        !Number.isFinite(amplitude)) throw RangeError('Invalid MIDI note')
    const start = ticks(startSec)
    const end = Math.max(start + 1, ticks(startSec + durationSec))
    const note = { pitchMidi, velocity: Math.max(1, Math.min(127, Math.round(amplitude * 127))) }
    events.push({ tick: start, on: true, note }, { tick: end, on: false, note })
  }
  // Note-off first at a shared tick. Separate overlapping unisons by channel.
  events.sort((a, b) => a.tick - b.tick || a.on - b.on)
  const track = [0, 255, 81, 3, tempo >> 16, tempo >> 8 & 255, tempo & 255]
  const used = new Uint16Array(128)
  let last = 0
  for (const { tick, on, note } of events) {
    const pitch = note.pitchMidi
    if (on) {
      note.channel = channels.find(c => !(used[pitch] & (1 << c)))
      if (note.channel === undefined) throw RangeError('Too many overlapping unisons')
      used[pitch] |= 1 << note.channel
    } else {
      used[pitch] &= ~(1 << note.channel)
    }
    track.push(...delta(tick - last), (on ? 144 : 128) | note.channel, pitch, on ? note.velocity : 0)
    last = tick
  }
  track.push(0, 255, 47, 0)
  const data = new Uint8Array(22 + track.length)
  data.set([77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, PPQ >> 8, PPQ & 255, 77, 84, 114, 107])
  new DataView(data.buffer).setUint32(18, track.length)
  data.set(track, 22)
  return data
}

// Strict reader for the subset written above. Returns { bpm, notes }.
export function parseMidiForTest(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  function check(condition) {
    if (!condition) throw Error('Invalid MIDI data')
  }
  check(view.getUint32(0) === 0x4d546864 && view.getUint32(4) === 6 &&
    view.getUint32(8) === 1 && view.getUint16(12) === PPQ &&
    view.getUint32(14) === 0x4d54726b && view.getUint32(18) === bytes.length - 22)
  let i = 22
  const byte = () => view.getUint8(i++)
  check(byte() === 0 && byte() === 255 && byte() === 81 && byte() === 3)
  const tempo = byte() * 65536 + byte() * 256 + byte()
  check(tempo > 0)
  const seconds = ticks => ticks * tempo / (PPQ * 1e6)
  const notes = [], active = new Map()
  let tick = 0
  for (;;) {
    let d = 0, b, count = 0
    do {
      check(++count <= 4)
      b = byte()
      d = d * 128 + (b & 127)
    } while (b & 128)
    tick += d
    const status = byte(), pitchMidi = byte(), velocity = byte()
    if (status === 255) {
      check(pitchMidi === 47 && velocity === 0 && i === bytes.length && !active.size)
      return { bpm: 60e6 / tempo, notes }
    }
    check(pitchMidi < 128 && velocity < 128)
    const id = (status & 15) * 128 + pitchMidi
    if (status >> 4 === 9) {
      check(velocity && !active.has(id))
      const note = { pitchMidi, startSec: seconds(tick), durationSec: 0, amplitude: velocity / 127 }
      active.set(id, { note, tick })
      notes.push(note)
    } else {
      check(status >> 4 === 8 && velocity === 0 && active.has(id))
      const start = active.get(id)
      check(start.tick < tick)
      start.note.durationSec = seconds(tick - start.tick)
      active.delete(id)
    }
  }
}
