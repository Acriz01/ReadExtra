// Translation packs on this device: finding, downloading, checking, removing.
import { platform } from '../platform/index.js'
import { store } from '../store.js'
import { makeZipLoader } from '../../vendor/foliate-js/view.js'
import { findRoute, readCatalogue } from './catalogue.js'
import { LANGUAGES } from './languages.js'

const SERVER = 'https://firefox.settings.services.mozilla.com/v1'
const REGISTRY = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json'
const FRESH = 7 * 86400000

const hex = buffer => [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('')
/** Files come packed with gzip, or as they are. */
const unpacked = async data => {
    const [a, b] = new Uint8Array(data, 0, 2)
    return a === 0x1f && b === 0x8b ? new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : data
}
const fileHash = async name => hex(await crypto.subtle.digest('SHA-256', await unpacked(await platform.readData(name))))
const sameLanguage = (a, b) => a.split('-')[0] === b.split('-')[0]

class Packs extends EventTarget {
    installed = []
    #catalogue = null
    #loading = null
    #jobs = new Map()

    #ready
    init() {
        return this.#ready ??= (async () => {
            const [own, builtIn] = await Promise.all([platform.load('mt-packs.json').catch(() => null), fetch('/mt/packs/packs.json').then(r => r.ok ? r.json() : [], () => [])])
            // a pack somebody downloaded comes before the one the app brought along
            this.installed = [...own ?? [], ...builtIn.map(pack => ({ ...pack, builtIn: true }))]
        })()
    }
    #changed() { this.dispatchEvent(new Event('change')) }
    #save() { platform.save('mt-packs.json', this.installed.filter(pack => !pack.builtIn)); this.#changed() }
    /** The bytes of one file of a pack. */
    async read(pack, { name }) {
        if (!pack.builtIn) return platform.readData(name)
        const response = await fetch('/mt/packs/' + name)
        if (!response.ok) throw new Error('missing ' + name)
        return response.arrayBuffer()
    }
    get #server() { return store.settings.translate.server || SERVER }

    async #json(url) {
        const { status, data } = await platform.request({ url, method: 'GET', headers: {} })
        if (status !== 200) throw new Error('HTTP ' + status)
        return JSON.parse(new TextDecoder().decode(data))
    }
    /** What there is to download. Kept for a week, and used while offline. */
    async catalogue() {
        this.#catalogue ??= await platform.load('mt-catalogue.json').catch(() => null)
        if (this.#catalogue && Date.now() - this.#catalogue.time < FRESH && this.#catalogue.server === this.#server && this.#catalogue.form === 2) return this.#catalogue.packs
        return this.#loading ??= (async () => {
            try {
                const [{ data }, registry] = await Promise.all([this.#json(`${this.#server}/buckets/main/collections/translations-models-v2/records`), this.#json(store.settings.translate.registry || REGISTRY)])
                const packs = readCatalogue(data, registry)
                if (!packs.length) throw new Error('empty list')
                this.#catalogue = { time: Date.now(), server: this.#server, files: registry.baseUrl.replace(/\/?$/, '/'), form: 2, packs }
                platform.save('mt-catalogue.json', this.#catalogue)
            } catch (error) { if (this.#catalogue?.form !== 2) throw error }
            finally { this.#loading = null }
            return this.#catalogue.packs
        })()
    }
    /** Every language that can be translated from or to, English and Chinese first. */
    languages() {
        const packs = this.#catalogue?.packs
        if (!packs) return LANGUAGES
        const all = new Set(packs.flatMap(({ from, to }) => [from, to]))
        return [...LANGUAGES.filter(code => all.has(code)), ...[...all].filter(code => !LANGUAGES.includes(code)).sort()]
    }

    route(from, to) { return findRoute(this.installed, from, to) }
    /** The packs still to download for this direction, or null when there are none for it. */
    async missing(from, to) {
        if (this.route(from, to)) return []
        // a pack that is here already is used, so that only the other half is downloaded
        const all = await this.catalogue()
        const route = findRoute([...this.installed, ...all], from, to)
        return route ? route.filter(pack => !this.installed.includes(pack)) : null
    }

    progress(pack) { return this.#jobs.get(pack.from + pack.to) }
    get busy() { return this.#jobs.size > 0 }
    async download(pack) {
        const key = pack.from + pack.to
        if (this.#jobs.has(key)) return
        const job = { done: 0, total: pack.size }
        this.#jobs.set(key, job)
        this.#changed()
        const saved = []
        try {
            const files = []
            let before = 0
            for (const file of pack.files) {
                const name = `mt-${file.hash.slice(0, 24)}.bin`
                // Different directions can share a vocabulary file. Reuse it
                // only after checking its actual bytes against this catalogue.
                if (this.#used(name) && await fileHash(name).catch(() => null) === file.hash) {
                    files.push({ type: file.type, name })
                    before += file.size
                    job.done = Math.min(pack.size, before)
                    this.dispatchEvent(new Event('progress'))
                    continue
                }
                saved.push(name)
                await platform.downloadData(this.#catalogue.files + file.path, name, done => {
                    job.done = Math.min(pack.size, before + done)
                    this.dispatchEvent(new Event('progress'))
                })
                before += file.size
                // the checksum comes from Mozilla's list; anything else is thrown away
                if (await fileHash(name) !== file.hash) throw new Error('checksum')
                files.push({ type: file.type, name })
            }
            this.#add({ from: pack.from, to: pack.to, version: pack.version, size: pack.size, files })
        } catch (error) {
            for (const name of saved) if (!this.#used(name)) platform.remove(name)
            throw error
        } finally { this.#jobs.delete(key); this.#changed() }
    }
    #used(name) {
        return this.installed.some(pack => !pack.builtIn && pack.files.some(file => file.name === name))
    }
    #discardUnused(pack) {
        for (const { name } of pack.files) if (!this.#used(name)) platform.remove(name)
    }
    #add(pack) {
        const old = this.installed.find(p => !p.builtIn && p.from === pack.from && p.to === pack.to)
        this.installed = [pack, ...this.installed.filter(p => p !== old)]
        if (old) this.#discardUnused(old)
        this.#save()
    }
    remove(pack) {
        if (pack.builtIn || !this.installed.includes(pack)) return
        this.installed = this.installed.filter(p => p !== pack)
        this.#discardUnused(pack)
        this.#save()
    }

    /** A pack from a file: a zip with pack.json and the model files (see docs/PLUGINS.md). */
    async install(name, data) {
        const loader = await makeZipLoader(new File([data], name))
        const entry = loader.entries.map(e => e.filename).find(f => /(^|\/)pack\.json$/.test(f))
        if (!entry) throw new Error('pack.json')
        const root = entry.slice(0, -'pack.json'.length)
        const list = [].concat(JSON.parse(await loader.loadText(entry)))
        for (const { from, to, version = '1', files } of list) {
            if (!from || !to || !files?.model || sameLanguage(from, to)) throw new Error('pack.json')
            const stored = []
            let size = 0
            for (const [type, file] of Object.entries(files)) {
                const bytes = new Uint8Array(await (await loader.loadBlob(root + file)).arrayBuffer())
                const own = `mt-${hex(await crypto.subtle.digest('SHA-256', bytes)).slice(0, 24)}.bin`
                await platform.writeData(own, bytes)
                stored.push({ type, name: own, zst: file.endsWith('.zst') })
                size += bytes.length
            }
            this.#add({ from, to, version, size, files: stored })
        }
        return list
    }
}
export const packs = new Packs()
