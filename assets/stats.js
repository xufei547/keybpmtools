try {
  if (location.protocol === 'https:' && ['keybpmtools.com', 'www.keybpmtools.com'].includes(location.hostname)
      && window.top === window && navigator.globalPrivacyControl !== true && navigator.doNotTrack !== '1') {
    const { site, api, version } = document.currentScript.dataset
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
