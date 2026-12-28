// Shared by the renderer on Android and the trusted Electron main process.
// The project publishes numeric vX.Y.Z tags, including GitHub prereleases.
const REPO = 'Acriz01/ReadExtra'
const API = 'https://api.github.com/repos/' + REPO + '/releases?per_page=100'
const PAGE = 'https://github.com/' + REPO + '/releases'
const headers = { Accept: 'application/vnd.github+json', 'Cache-Control': 'no-cache' }
const formats = { android: 'android.apk', win32: 'win.zip', darwin: 'mac.zip' }
const valid = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/
function compare(a, b) {
    const x = a.split('.').map(Number), y = b.split('.').map(Number)
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}
function selectRelease(list, current, platform) {
    if (!Array.isArray(list) || !valid.test(current) || !formats[platform]) throw new Error('release')
    let pending = false, best = null
    for (const item of list) {
        if (!item || item.draft || typeof item.tag_name !== 'string' || !item.tag_name.startsWith('v')) continue
        const version = item.tag_name.slice(1)
        if (!valid.test(version) || compare(version, current) <= 0 || (best && compare(version, best.version) <= 0)) continue
        pending = true
        const name = 'ReadExtra-' + version + '-' + formats[platform]
        const url = PAGE + '/download/v' + version + '/' + name
        const file = Array.isArray(item.assets) && item.assets.find(f => f?.name === name && f.state === 'uploaded')
        if (!file || file.browser_download_url !== url || !Number.isSafeInteger(file.size) || file.size < 1 ||
            file.size > 1073741824 || !/^sha256:[0-9a-f]{64}$/i.test(file.digest)) continue
        best = { version, name, url, sha256: file.digest.slice(7).toLowerCase(), size: file.size,
            preview: !!item.prerelease, notes: typeof item.body === 'string' ? item.body.slice(0, 5000).trim() : '' }
    }
    if (!best && pending) throw new Error('asset')
    return best
}
module.exports = { API, PAGE, headers, selectRelease }

