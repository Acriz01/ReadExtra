// Translation as the reader sees it: one call, whichever service does the work.
// Everything that was translated is kept in a file per book, so opening the
// book again costs nothing and always shows the same words.
import { platform } from '../platform/index.js'
import { store } from '../store.js'
import { language } from '../i18n/index.js'
import { plugins } from '../plugins/host.js'
import { translateHere } from './engine.js'
import { packs } from './packs.js'
import { prepare, tidy } from './languages.js'

/** Short fingerprint of a paragraph (cyrb53). */
export const fingerprint = text => {
    let a = 0xdeadbeef, b = 0x41c6ce57
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i)
        a = Math.imul(a ^ c, 2654435761)
        b = Math.imul(b ^ c, 1597334677)
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}
const flat = text => text.replace(/\s+/g, ' ').trim()

export const translators = () => [{ id: 'local' }, ...plugins.translators()]
export const translator = () => translators().find(({ id }) => id === store.settings.translate.service) ?? translators()[0]
/** Where translations go when nothing else was chosen: the language of the interface. */
export const targetLanguage = () => {
    const { to } = store.settings.translate
    if (to && to !== 'auto') return to
    const ui = language()
    return packs.languages().includes(ui) ? ui : 'en'
}

const inPieces = async (texts, from, to) => {
    const jobs = texts.map(text => prepare(text, from))
    const answers = await translateHere(jobs.flatMap(({ parts }) => parts.map(flat)), { from, to })
    let at = 0
    return jobs.map(({ parts, join }) => join(answers.slice(at, at += parts.length)))
}

export class BookTranslation {
    #file
    #kept = { version: 1, sets: {} }
    #timer
    #dirty = false
    #waiting = new Map()
    constructor(book, transient) {
        this.book = book
        this.#file = transient ? null : `tr-${book.id}.json`
    }
    async load() {
        const kept = this.#file && await platform.load(this.#file).catch(() => null)
        if (kept?.sets) this.#kept = kept
    }
    /** Direction and service; each combination keeps its own words. */
    use(from, to) {
        this.from = from
        this.to = to
        this.service = translator().id
        this.key = [this.service, from, to].join('|')
    }
    get #set() { return this.#kept.sets[this.key] ??= {} }
    get count() { return Object.keys(this.#kept.sets[this.key] ?? {}).length }
    /** The kept translation, or undefined. */
    get(text) { return this.#set[fingerprint(flat(text))] }

    /** Translates a few paragraphs; those done before come from the file. */
    async run(texts) {
        const set = this.#set, { from, to, service } = this
        const keys = texts.map(text => fingerprint(flat(text)))
        const fresh = new Map()
        keys.forEach((key, i) => { if (set[key] === undefined && !this.#waiting.has(key)) fresh.set(key, service === 'local' ? texts[i].trim() : flat(texts[i])) })
        if (fresh.size) {
            const list = [...fresh.values()]
            const work = (service === 'local' ? inPieces(list, from, to) : plugins.translate(service, list, { from, to })).then(answers => {
                if (answers?.length !== list.length) throw new Error('incomplete answer')
                ;[...fresh.keys()].forEach((key, i) => { set[key] = tidy(String(answers[i]), to, list[i]) })
                this.#keep()
            }).finally(() => { for (const key of fresh.keys()) this.#waiting.delete(key) })
            for (const key of fresh.keys()) this.#waiting.set(key, work)
        }
        await Promise.all(new Set(keys.map(key => this.#waiting.get(key)).filter(Boolean)))
        return keys.map(key => set[key])
    }
    forget() {
        delete this.#kept.sets[this.key]
        this.#keep()
    }
    #keep() {
        this.#dirty = true
        this.#timer ??= setTimeout(() => this.flush(), 6000 + this.count * 3)
    }
    flush() {
        clearTimeout(this.#timer)
        this.#timer = null
        if (this.#dirty && this.#file && store.get(this.book.id)) platform.save(this.#file, this.#kept)
        this.#dirty = false
    }
}
