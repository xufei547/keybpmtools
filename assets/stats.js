try {
  if (location.protocol === 'https:' && ['keybpmtools.com', 'www.keybpmtools.com'].includes(location.hostname)
      && window.top === window && navigator.globalPrivacyControl !== true && navigator.doNotTrack !== '1') {
    const { site, api, version } = document.currentScript.dataset
    // Steps named before the tracker arrives wait here. It replays them on load.
    const queue = (...step) => { if (queue.q.length < 20) queue.q.push(step) }
    queue.q = []
    window.pvuv = queue
    const tracker = document.createElement('script')
    tracker.async = true
    tracker.src = '/vendor/pvuv/f.js?v=' + version
    Object.assign(tracker.dataset, {
      site, api, cookieless: 'always', sensors: 'off',
      exitIntent: 'off', downloads: 'off', spa: 'false'
    })
    document.head.appendChild(tracker)
  }
} catch {}
