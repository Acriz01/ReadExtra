// Page side of the translation worker. Starts when something is to be
// translated and goes away again after a while, because it needs much memory.
import { packs } from './packs.js'
import { getConverter, loadConverter } from '../text/convert.js'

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

const toScript = async (texts, code) => {
    const way = code === 'zh-Hant' ? 'trad' : 'simp'
    await loadConverter(way)
    return texts.map(getConverter(way))
}
/** Translates on this device. The packs must be there already. */
// Bergamot keeps a model's memory until the worker exits. Queue requests so a
// change of language never tears down a model in the middle of a translation.
let tail = Promise.resolve()
export const translateHere = (texts, options) => {
    const task = tail.then(() => run(texts, options))
    tail = task.then(() => {}, () => {})
    return task
}

const run = async (texts, { from, to }) => {
    const route = packs.route(from, to)
    if (!route) throw Object.assign(new Error('no pack'), { code: 'pack' })
    clearTimeout(timer)
    try {
        const keys = route.map(pack => pack.files.map(file => file.name).join())
        // Keep both halves of a pivot, but don't accumulate unrelated models.
        if ([...loaded].some(key => !keys.includes(key))) stopEngine()
        await start()
        for (const [i, pack] of route.entries()) {
            const key = keys[i]
            if (loaded.has(key)) continue
            const files = {}
            for (const file of pack.files) files[file.type] = await packs.read(pack, file)
            await send('model', { key, from: pack.from.split('-')[0], to: pack.to.split('-')[0], files }, Object.values(files))
            loaded.add(key)
        }
        // a pack for the other way of writing Chinese: converted on the way in or out
        const first = route[0].from, last = route.at(-1).to
        const given = first === from ? texts : await toScript(texts, first)
        const answers = await send('translate', { route: keys, texts: given })
        return last === to ? answers : await toScript(answers, to)
    } catch (error) {
        stopEngine()
        throw error
    } finally { if (worker) timer = setTimeout(stopEngine, IDLE) }
}
