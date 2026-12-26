import MusicTempo from '../../vendor/music-tempo/music-tempo.mjs'
import { resample } from './decode.js'

export function estimateTempo(mono, sampleRate) {
  try {
    // 10 ms hop. Limit the library's temporary JS arrays on long recordings
    // by using a lower analysis rate, retaining the original time axis.
    const samples = resample(mono, sampleRate, 11000)
    if (!samples.some(x => Math.abs(x) > 1e-6)) throw Error('silence')
    const track = new MusicTempo(samples, { bufferSize: 512, hopSize: 110 })
    const bpm = Math.round(Number(track.tempo) * 10) / 10
    if (!(bpm > 0 && Number.isFinite(bpm)) || track.beats.length < 2) throw Error('no beats')
    const candidates = [{ bpm, label: 'main' }]
    if (bpm / 2 >= 40) candidates.push({ bpm: bpm / 2, label: 'half' })
    if (bpm * 2 <= 220) candidates.push({ bpm: bpm * 2, label: 'double' })
    return { bpm, candidates, beats: track.beats }
  } catch (cause) {
    throw Object.assign(new Error('no_tempo', { cause }), { code: 'no_tempo' })
  }
}
