// Page side of the translation worker. Starts when something is to be
// translated and goes away again after a while, because it needs much memory.
import { platform } from '../platform/index.js'
import { packs } from './packs.js'

const IDLE = 90000
let worker, ready, timer, serial = 0
const waiting = new Map()
const loaded = new Set()

const send = (type, job = {}, transfer = []) => new Promise((resolve, reject) => {
    const id = ++serial
    waiting.set(id, { resolve, reject })
    worker.postMessage({ id, type, ...job }, transfer)
})
export const stopEngine = () => {
    clearTimeout(timer)
    worker?.terminate()
    worker = ready = null
    loaded.clear()
    for (const { reject } of waiting.values()) reject(Object.assign(new Error('stopped'), { code: 'stopped' }))
    waiting.clear()
}
const start = () => ready ??= (async () => {
    const [code, wasm] = await Promise.all(['/mt/worker.js', '/mt/engine.wasm'].map(async url => (await fetch(url)).arrayBuffer()))
    // started from a blob: some Android versions do not hand worker requests to the app
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
    worker = new Worker(url)
    URL.revokeObjectURL(url)
    worker.onmessage = ({ data: { id, value, error } }) => {
        const job = waiting.get(id)
        waiting.delete(id)
        error ? job?.reject(new Error(error)) : job?.resolve(value)
    }
    worker.onerror = e => { console.warn('translation', e.message); stopEngine() }
    await send('init', { wasm }, [wasm])
})().catch(error => { stopEngine(); throw error })

/** Translates on this device. The packs must be there already. */
export const translateHere = async (texts, { from, to }) => {
    const route = packs.route(from, to)
    if (!route) throw Object.assign(new Error('no pack'), { code: 'pack' })
    clearTimeout(timer)
    try {
        await start()
        const keys = []
        for (const pack of route) {
            const key = pack.files.map(file => file.name).join()
            keys.push(key)
            if (loaded.has(key)) continue
            const files = {}
            for (const { type, name, zst } of pack.files) files[type] = { data: await platform.readData(name), zst }
            await send('model', { key, from: pack.from.split('-')[0], to: pack.to.split('-')[0], files }, Object.values(files).map(file => file.data))
            loaded.add(key)
        }
        return await send('translate', { route: keys, texts })
    } finally { clearTimeout(timer); timer = setTimeout(stopEngine, IDLE) }
}
