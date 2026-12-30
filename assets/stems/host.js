(() => {
  const frame = document.querySelector('.stem-frame')
  const origin = new URL(frame.src).origin
  const tool = location.pathname.includes('stem-splitter') ? 'stems' : 'vocal'
  const steps = ['file', 'gateout', 'login', 'ready', 'gate', 'waiting', 'uploading', 'result', 'error']
  const seen = new Set()
  window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow || event.origin !== origin) return
    const msg = event.data
    if (msg?.type === 'stems:height' && Number.isInteger(msg.height) && msg.height >= 100 && msg.height <= 6000) {
      frame.height = String(msg.height)
    }
    // The tool names the screen it shows, never the file or the account.
    if (msg?.type === 'stems:step' && steps.includes(msg.step) && !seen.has(msg.step)) {
      seen.add(msg.step)
      try { if (typeof window.pvuv === 'function') window.pvuv('event', 'app_step', { tool, step: msg.step }) } catch {}
    }
  })
})()
