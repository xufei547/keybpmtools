// Schedule against the audio clock, with a short look-ahead. Pausing or seeking
// cancels already scheduled voices, including the tails of sustained notes.
export function createNotePlayer(audioContext, notes) {
  const events = [...notes].sort((a, b) => a.startSec - b.startSec)
  const duration = events.reduce((end, n) => Math.max(end, n.startSec + n.durationSec), 0)
  const voices = new Set()
  let offset = 0, epoch = 0, next = 0, timer = null
  let callback = () => {}
  const position = () => timer === null ? offset : Math.min(duration, audioContext.currentTime - epoch)

  function voice(note) {
    const start = Math.max(audioContext.currentTime, epoch + note.startSec)
    const stop = epoch + note.startSec + note.durationSec
    if (stop <= start) return
    const osc = audioContext.createOscillator()
    const gain = audioContext.createGain()
    const level = 0.09 * note.amplitude
    osc.frequency.value = 440 * 2 ** ((note.pitchMidi - 69) / 12)
    const ramp = Math.min(0.008, (stop - start) / 3)
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(level, start + ramp)
    gain.gain.setValueAtTime(level, stop - ramp)
    gain.gain.linearRampToValueAtTime(0, stop)
    osc.connect(gain)
    gain.connect(audioContext.destination)
    voices.add(osc)
    osc.onended = () => {
      voices.delete(osc)
      osc.disconnect()
      gain.disconnect()
    }
    osc.start(start)
    osc.stop(stop)
  }

  function pause() {
    offset = position()
    clearInterval(timer)
    timer = null
    for (const voice of voices) {
      voice.disconnect()
      voice.stop()
    }
    voices.clear()
    callback(offset)
  }
  function tick() {
    const now = position()
    if (now >= duration) return pause()
    while (next < events.length && events[next].startSec <= now + 0.2) voice(events[next++])
    callback(now)
  }
  function play() {
    if (timer !== null || !events.length) return
    if (offset >= duration) offset = 0
    if (audioContext.state === 'suspended' && typeof audioContext.startRendering !== 'function') {
      audioContext.resume().catch(() => {
        // A rejected resume must leave the player available for another click.
        if (audioContext.state === 'suspended') pause()
      })
    }
    epoch = audioContext.currentTime - offset
    next = 0
    timer = setInterval(tick, 40)
    tick()
  }
  function seek(sec) {
    if (!Number.isFinite(sec)) throw RangeError('Invalid seek time')
    const playing = timer !== null
    if (playing) pause()
    offset = Math.max(0, Math.min(duration, sec))
    if (playing && offset < duration) play()
    else callback(offset)
  }
  return { play, pause, seek, onTime(cb) { callback = cb } }
}
