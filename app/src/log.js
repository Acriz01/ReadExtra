// A short diary of what the app did, for finding out what went wrong. It stays
// on the device; people can look at it, copy it or save it as a text file.
import { platform } from './platform/index.js'

const MOST = 600
let lines = [], timer
const clock = () => { const d = new Date(), two = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}` }
const say = value => value instanceof Error ? value.stack?.startsWith(value.name) ? value.stack.split('\n').slice(0, 4).join(' | ') : `${value.name}: ${value.message}`
    : typeof value === 'string' ? value : (() => { try { return JSON.stringify(value) } catch { return String(value) } })()

export const log = (...parts) => {
    const line = `${clock()} ${parts.map(say).join(' ')}`.slice(0, 700)
    // the same trouble a hundred times over says no more than once
    if (lines.at(-1)?.slice(20) === line.slice(20)) return
    lines.push(line)
    if (lines.length > MOST) lines = lines.slice(-MOST)
    clearTimeout(timer)
    timer = setTimeout(keepLog, 2500)
}
export const keepLog = () => { clearTimeout(timer); if (lines.length) platform.save('log.json', lines) }
export const logText = () => lines.join('\n')
export const clearLog = () => { lines = []; clearTimeout(timer); platform.remove('log.json') }
export const seconds = since => `${((performance.now() - since) / 1000).toFixed(1)} s`

export const startLog = async version => {
    const before = await platform.load('log.json').catch(() => null)
    if (Array.isArray(before)) lines = [...before, ...lines].slice(-MOST)
    log(`--- ReadExtra ${version}, ${navigator.userAgent}, ${innerWidth}x${innerHeight} @${devicePixelRatio}`)
    for (const kind of ['warn', 'error']) {
        const real = console[kind].bind(console)
        console[kind] = (...parts) => { real(...parts); log(kind + ':', ...parts) }
    }
    addEventListener('error', e => log('error:', e.error ?? e.message))
    addEventListener('unhandledrejection', e => log('error:', e.reason))
    document.addEventListener('visibilitychange', () => { if (document.hidden) keepLog() })
}
