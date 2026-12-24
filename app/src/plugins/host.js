// Installs, starts and stops plugins, and answers their calls.
import { platform } from '../platform/index.js'
import { store } from '../store.js'
import { addLanguage, language, removeLanguage } from '../i18n/index.js'
import { makeZipLoader } from '../../vendor/foliate-js/view.js'
import { toast } from '../ui/dom.js'
import { runtime } from './runtime.js'

const API = 1
const MAX_TEXT = 4 * 1024 * 1024

const xmlTree = node => ({
    name: node.localName,
    attributes: Object.fromEntries([...node.attributes].map(a => [a.name, a.value])),
    children: [...node.children].map(xmlTree),
    text: node.children.length ? '' : node.textContent.trim(),
})

class PluginHost extends EventTarget {
    #running = new Map()
    #serial = 0
    get installed() { return Object.values(store.settings.plugins) }
    #all(kind) { return [...this.#running.values()].flatMap(p => [...p.items.values()].filter(i => i.kind === kind)) }
    #changed() { this.dispatchEvent(new Event('change')) }

    async init() { await Promise.all(this.installed.filter(p => p.enabled).map(p => this.#start(p).catch(e => console.warn(p.manifest.id, e)))) }

    // ---- installing
    /** Reads a .zip with plugin.json inside, or a single .json language file. */
    async read(name, data) {
        let files = {}
        if (/\.json$/i.test(name)) files = { 'plugin.json': new TextDecoder().decode(data) }
        else {
            const loader = await makeZipLoader(new File([data], name))
            const entry = loader.entries.map(e => e.filename).filter(f => /(^|\/)plugin\.json$/.test(f)).sort((a, b) => a.length - b.length)[0]
            if (!entry) throw new Error('plugin.json')
            const root = entry.slice(0, -'plugin.json'.length)
            for (const { filename, uncompressedSize } of loader.entries)
                if (filename.startsWith(root) && /\.(js|json|md|txt)$/.test(filename) && uncompressedSize < MAX_TEXT)
                    files[filename.slice(root.length)] = await loader.loadText(filename)
        }
        const manifest = JSON.parse(files['plugin.json'])
        if (!/^[a-z0-9][a-z0-9.-]{1,60}$/.test(manifest.id ?? '')) throw new Error('id')
        if (!manifest.name) throw new Error('name')
        if ((manifest.api ?? API) > API) throw new Error('api ' + manifest.api)
        return { manifest, files }
    }
    async install({ manifest, files }) {
        const old = store.settings.plugins[manifest.id]
        this.#stop(manifest.id)
        platform.save(`plugin-${manifest.id}.json`, files)
        const entry = { manifest, enabled: true, settings: old?.settings ?? {} }
        store.set({ plugins: { ...store.settings.plugins, [manifest.id]: entry } })
        await this.#start(entry)
        this.#changed()
    }
    async setEnabled(id, enabled) {
        const entry = store.settings.plugins[id]
        entry.enabled = enabled
        store.set({ plugins: store.settings.plugins })
        enabled ? await this.#start(entry) : this.#stop(id)
        this.#changed()
    }
    setSettings(id, settings) {
        store.settings.plugins[id].settings = settings
        store.set({ plugins: store.settings.plugins })
        this.#running.get(id)?.worker?.postMessage({ settings: this.#settings(store.settings.plugins[id]) })
    }
    remove(id) {
        this.#stop(id)
        const { [id]: _, ...rest } = store.settings.plugins
        store.set({ plugins: rest })
        platform.remove(`plugin-${id}.json`)
        this.#changed()
    }
    #settings({ manifest, settings }) {
        return { ...Object.fromEntries((manifest.settings ?? []).map(s => [s.key, s.default ?? ''])), ...settings }
    }

    // ---- running
    async #start(entry) {
        const { manifest } = entry
        const files = await platform.load(`plugin-${manifest.id}.json`)
        if (!files) return
        const plugin = { manifest, items: new Map(), asked: new Map(), languages: [] }
        this.#running.set(manifest.id, plugin)
        for (const { code, name, file, texts } of manifest.languages ?? []) {
            addLanguage(code, name, texts ?? JSON.parse(files[file]))
            plugin.languages.push(code)
        }
        if (!manifest.main) return
        const url = URL.createObjectURL(new Blob([runtime, `Object.assign(readextra.settings, ${JSON.stringify(this.#settings(entry))});\n`, files[manifest.main]], { type: 'text/javascript' }))
        const worker = plugin.worker = new Worker(url)
        worker.onmessage = ({ data }) => this.#message(plugin, data)
        worker.onerror = e => {
            plugin.error = e.message
            console.warn(manifest.id, e.message)
            this.#changed()
        }
    }
    #stop(id) {
        const plugin = this.#running.get(id)
        if (!plugin) return
        plugin.worker?.terminate()
        for (const { reject } of plugin.asked.values()) reject(new Error('stopped'))
        plugin.languages.forEach(removeLanguage)
        this.#running.delete(id)
    }
    errorOf(id) { return this.#running.get(id)?.error }

    async #message(plugin, data) {
        if (data.answer) {
            const job = plugin.asked.get(data.answer)
            plugin.asked.delete(data.answer)
            data.error ? job?.reject(new Error(data.error)) : job?.resolve(data.value)
            return
        }
        try { plugin.worker.postMessage({ reply: data.id, value: await this.#serve(plugin, data.call, data.args) }) }
        catch (error) { plugin.worker?.postMessage({ reply: data.id, error: String(error?.message ?? error) }) }
    }
    #ask(plugin, handler, ...args) {
        return new Promise((resolve, reject) => {
            const id = ++this.#serial
            plugin.asked.set(id, { resolve, reject })
            plugin.worker.postMessage({ ask: id, handler, args })
        })
    }
    #need(plugin, permission) {
        if (!plugin.manifest.permissions?.includes(permission)) throw new Error(`plugin.json lacks the "${permission}" permission`)
    }
    async #serve(plugin, call, args) {
        const { id: pluginId } = plugin.manifest
        switch (call) {
            case 'register': {
                const [kind, info] = args
                const id = `${pluginId}/${info.id}`
                plugin.items.set(`${kind}/${id}`, { ...info, kind, id, plugin })
                this.#changed()
                return id
            }
            case 'fetch': {
                this.#need(plugin, 'network')
                const [url, { method = 'GET', headers = {}, body } = {}] = args
                return platform.request({ url, method, headers, body })
            }
            case 'parseXML': {
                const doc = new DOMParser().parseFromString(args[0], 'text/xml')
                if (doc.querySelector('parsererror')) throw new Error('XML')
                return xmlTree(doc.documentElement)
            }
            case 'toast': return toast(`${plugin.manifest.name}：${args[0].slice(0, 200)}`)
            case 'library.list': {
                this.#need(plugin, 'library')
                return store.visible.map(b => ({
                    id: b.id, title: b.t, author: b.a, format: b.f, path: b.p, size: b.s, favourite: !!b.fav,
                    progress: store.state(b.id).f ?? 0, shelves: store.shelves.filter(s => b.sh?.includes(s.id)).map(s => s.name),
                }))
            }
            case 'library.update': {
                this.#need(plugin, 'library')
                const [id, { title, author }] = args
                const book = store.get(id)
                if (book) store.edit(id, { title: String(title || book.t), author: String(author ?? book.a) })
                return true
            }
            case 'library.addToShelf': {
                this.#need(plugin, 'library')
                const [ids, name] = args
                const shelf = store.shelves.find(s => s.name === name) ?? store.addShelf(String(name))
                store.setShelf(ids.filter(id => store.get(id)), shelf.id, true)
                return true
            }
        }
        throw new Error('unknown call ' + call)
    }

    // ---- what plugins add
    voices() { return this.#all('voice').map(({ id, name, lang, plugin }) => ({ id, name: `${name}（${plugin.manifest.name}）`, lang: lang ?? 'zh', plugin: true })) }
    async speak(id, text) {
        const voice = this.#all('voice').find(v => v.id === id)
        if (!voice) throw new Error('voice')
        const sound = await this.#ask(voice.plugin, voice.speak, { text })
        return new Blob([sound.data ?? sound], { type: sound.type ?? 'audio/mpeg' })
    }
    sources() {
        return this.#all('source').map(({ id, name, plugin, list, search }) => ({
            id, name, list: path => this.#ask(plugin, list, path ?? ''),
            search: search ? query => this.#ask(plugin, search, query) : null,
        }))
    }
    translators() { return this.#all('translator').map(({ id, name }) => ({ id, name })) }
    translate(id, texts, { from, to }) {
        const item = this.#all('translator').find(t => t.id === id)
        if (!item) throw new Error('translator')
        return this.#ask(item.plugin, item.translate, { texts, from, to })
    }
    commands() {
        return this.#all('command').map(({ id, title, plugin, run }) => ({
            id, title, run: book => this.#ask(plugin, run, { id: book.id, title: book.t, author: book.a, format: book.f, path: book.p })
                .catch(error => toast(`${plugin.manifest.name}：${error.message}`)),
        }))
    }
    get language() { return language() }
}

export const plugins = new PluginHost()
