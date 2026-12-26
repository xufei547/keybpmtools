export function createTapTempo() {
  const times = []
  function reset() { times.length = 0 }
  function tap(timeMs) {
    const gap = timeMs - times.at(-1)
    if (gap >= 2000 || gap <= 0) reset()
    times.push(timeMs)
    if (times.length > 9) times.shift()
    if (times.length < 3) return null
    return 60000 * (times.length - 1) / (timeMs - times[0])
  }
  return { tap, reset }
}
