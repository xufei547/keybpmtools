export const clamp = (n, min, max) => Math.max(min, Math.min(max, n))
export const bpmText = n => n.toFixed(1)
export const percent = ratio => Math.floor(100 * clamp(ratio, 0, 1))
export const fileName = (name, ext) => name.replace(/\.[^.]+$/, '') + '.' + ext

export function wavName(name, { semitones, speed, range }) {
  const stem = name.replace(/\.[^.]*$/, '').replace(/[^a-zA-Z0-9._-]/gu, '-').replace(/^\.+/, '') || 'track'
  const pitch = semitones ? '-pitch' + (semitones > 0 ? '+' : '') + semitones : ''
  const rate = speed === 1 ? '' : '-speed' + speed.toFixed(2) + 'x'
  const suffix = (pitch + rate + (range ? '-loop' : '') || '-copy') + '.wav'
  return stem.slice(0, 80 - suffix.length) + suffix
}

export function rollTicks(seconds) {
  const step = [1, 2, 5, 10, 15, 30, 60].find(n => seconds <= n * 5) || 60
  return Array.from({ length: Math.floor(seconds / step) + 1 }, (_, i) => i * step)
}

export function acceptTap(now, last, repeat) {
  return !repeat && now - last >= 150
}

export function clock(sec) {
  return [Math.floor(sec / 60), Math.floor(sec % 60)].map(n => String(n).padStart(2, '0')).join(':')
}

export function limitsFor(limits, mobile) {
  const { mb, minutes } = mobile ? limits.mobile : limits.desktop
  return { maxBytes: mb * 1e6, maxSeconds: minutes * 60, mb, minutes }
}

export function errorText(code, limits) {
  return ({
    sample: ['Couldn’t load the sample', 'Check your connection and try again, or choose your own file.'],
    too_large: ['This file is too large', 'Choose a recording up to ' + limits.mb + ' MB.'],
    too_long: ['This recording is too long', 'Try a clip that lasts ' + limits.minutes + ' minutes or less.'],
    decode_failed: ['We couldn’t read this file', 'Try a different copy or another format, such as WAV.'],
    not_audio: ['This isn’t an audio file', 'Choose a recording in an audio format such as MP3 or WAV.'],
    no_tempo: ['We couldn’t find a beat', 'Try a steadier pulse or tap along to count the beat yourself.'],
    no_result: ['We couldn’t find a key or a beat', 'Try a recording with a clear melody and a steady pulse.'],
    no_key: ['We couldn’t estimate a key', 'Try a recording with a clear melody.'],
    no_chords: ['No chords found', 'Try a recording with a guitar, piano or full band.'],
    no_notes: ['We couldn’t find any notes', 'Try a single voice or instrument with distinct notes.'],
    model: ['Couldn’t load the note detector', 'Check your connection and try again.'],
    many: ['Choose one file', 'Drop a single recording into the player.'],
  })[code] || ['Couldn’t process this recording', 'Try a shorter clip or a different recording.']
}

export function relationText({ mode, second }) {
  const start = second.name
  return ({
    relative: start + ' is the relative ' + (mode === 'minor' ? 'major.' : 'minor.'),
    dominant: start + ' starts a fifth higher.',
    subdominant: start + ' starts a fourth higher.',
    parallel: start + ' shares the same tonic.',
    other: start + ' has a different tonic.',
  })[second.relation]
}

// Clamp the selection to at least one slider step and the available duration.
export function interval(start, end, duration, edge, limit = duration, step = .01) {
  const gap = Math.min(duration, step)
  if (edge === 'start') {
    start = clamp(start, 0, duration - gap)
    end = clamp(end, start + gap, Math.min(duration, start + limit))
  } else {
    end = clamp(end, gap, duration)
    start = clamp(start, Math.max(0, end - limit), end - gap)
  }
  return { start, end }
}

export function waveform(channels) {
  const step = channels[0].length / 168
  const bars = new Float32Array(168)
  for (const samples of channels) {
    for (let i = 0; i < bars.length; i++) {
      let peak = bars[i]
      for (let j = Math.floor(i * step); j < (i + 1) * step && j < samples.length; j++) {
        peak = Math.max(peak, Math.abs(samples[j]))
      }
      bars[i] = peak
    }
  }
  const scale = 36 / Math.max(.001, ...bars)
  return Array.from(bars, (v, i) => {
    const h = Math.max(1, Math.round(v * scale))
    return 'M' + (5 * i + 2) + ' ' + (40 - h) + 'v' + (2 * h)
  }).join('')
}
