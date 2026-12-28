(() => {
  const frame = document.querySelector('.stem-frame')
  const origin = new URL(frame.src).origin
  window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow || event.origin !== origin) return
    const msg = event.data
    if (msg?.type === 'stems:height' && Number.isInteger(msg.height) && msg.height >= 100 && msg.height <= 6000) {
      frame.height = String(msg.height)
    }
  })
})()
