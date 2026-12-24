// The one place where the shared interface meets the system it runs on.
// Reading goes through plain GET requests that every shell answers the same
// way; everything else is a small set of calls implemented per shell.
import { desktop } from './desktop.js'
import { android } from './android.js'
import { t } from '../i18n/index.js'

const getJSON = async (path, params = {}) => {
    const response = await fetch(path + '?' + new URLSearchParams(params))
    if (!response.ok) throw new Error(`${path}: ${response.status}`)
    return response.json()
}

const shell = globalThis.RxAndroid ? android : desktop

// what went wrong, without the wording of the system underneath
const explained = run => async (...args) => {
    try { return await run(...args) }
    catch (error) {
        const message = String(error?.message ?? error).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')
        throw new Error(/ERR_(INTERNET|NAME|ADDRESS|NETWORK|CONNECTION|TIMED|PROXY|SSL|CERT)|unable to resolve|failed to connect|ECONN|ENOTFOUND|time ?out/i.test(message) ? t('error.network') : message)
    }
}
let downloads = 0
const running = new Map()
shell.onFetchProgress(({ id, done, total }) => running.get(id)?.(done, total))

export const platform = {
    ...shell,
    request: explained(options => shell.request(options)),
    download: explained(options => shell.download(options)),
    scan: folders => getJSON('/~scan', { roots: JSON.stringify(folders) }),
    load: async name => {
        const text = await getJSON('/~load', { n: name })
        return text == null ? null : JSON.parse(text)
    },
    readData: async name => {
        const response = await fetch('/~data?' + new URLSearchParams({ n: name }))
        if (!response.ok) throw new Error('missing ' + name)
        return response.arrayBuffer()
    },
    /** Downloads into the app's own storage, reporting how far it is. */
    downloadData: async (url, name, onProgress) => {
        const id = ++downloads
        running.set(id, onProgress)
        try { return await explained(shell.fetchTo)({ id, url, name }) } finally { running.delete(id) }
    },
    stat: path => getJSON('/~stat', { p: path }),
    coverURL: (id, version) => `/~cover?id=${id}&v=${version}`,
    fileURL: (path, start, end) => '/~file?' + new URLSearchParams(
        start == null ? { p: path } : { p: path, a: start, b: end }),
}

const WHOLE = 48 * 1024 * 1024
const BLOCK = 512 * 1024

/** A File look-alike that reads a big book piece by piece instead of all at once. */
class RemoteFile {
    #cache = new Map()
    constructor(path, size) {
        this.path = path
        this.size = size
        this.name = path
        this.type = ''
    }
    async #block(index) {
        let block = this.#cache.get(index)
        if (block) {
            this.#cache.delete(index)
        } else {
            const start = index * BLOCK
            block = fetch(platform.fileURL(this.path, start, Math.min(this.size, start + BLOCK)))
                .then(res => { if (!res.ok) throw Object.assign(new Error('file not found'), { code: 'missing' }); return res.arrayBuffer() })
                .then(buffer => new Uint8Array(buffer))
        }
        this.#cache.set(index, block)
        if (this.#cache.size > 48) this.#cache.delete(this.#cache.keys().next().value)
        return block
    }
    async read(start, end) {
        const out = new Uint8Array(Math.max(0, end - start))
        const first = Math.floor(start / BLOCK), last = Math.floor(Math.max(start, end - 1) / BLOCK)
        const blocks = await Promise.all(Array.from({ length: last - first + 1 }, (_, i) => this.#block(first + i)))
        blocks.forEach((block, i) => {
            const base = (first + i) * BLOCK
            const from = Math.max(0, start - base), to = Math.min(block.length, end - base)
            if (to > from) out.set(block.subarray(from, to), base + from - start)
        })
        return out.buffer
    }
    slice(start = 0, end = this.size) {
        const clamp = n => Math.max(0, Math.min(this.size, n < 0 ? this.size + n : n))
        const a = clamp(start), b = Math.max(a, clamp(end))
        const file = this
        return {
            size: b - a,
            arrayBuffer: () => file.read(a, b),
            text: async () => new TextDecoder().decode(await file.read(a, b)),
            slice: (x = 0, y = b - a) => file.slice(a + x, Math.min(b, a + y)),
        }
    }
    arrayBuffer() { return this.read(0, this.size) }
}

export const openFile = async (path, size) => {
    if (size > WHOLE) return new RemoteFile(path, size)
    const response = await fetch(platform.fileURL(path))
    if (!response.ok) throw Object.assign(new Error('file not found'), { code: 'missing' })
    return new File([await response.blob()], path)
}
