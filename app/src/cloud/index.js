// Backup and sync of what the reader remembers: places in books, notes,
// shelves, favourites, titles and covers changed by hand. Off until somebody
// turns it on. Book files are never uploaded, changed or deleted.
import { platform } from '../platform/index.js'
import { store } from '../store.js'
import { toBase64 } from '../library/metadata.js'
import { asNewest, mergeAll, planChanges, takeSnapshot } from './merge.js'
import { GoogleDrive, folderPlace } from './places.js'

const KEEP = 14 // backups per device
const PIECE = 4096
const encode = value => new TextEncoder().encode(JSON.stringify(value))
const decode = bytes => JSON.parse(new TextDecoder().decode(bytes))
const day = time => { const d = new Date(time); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-') }

/** The same file has the same key on every device, whatever it is called. */
const fingerprint = async ({ p, s }) => {
    const spots = [0, Math.max(0, Math.floor(s / 2) - PIECE / 2), Math.max(0, s - PIECE)]
    const pieces = await Promise.all(spots.map(async at => {
        const response = await fetch(platform.fileURL(p, at, Math.min(s, at + PIECE)))
        if (!response.ok) throw new Error('missing')
        return new Uint8Array(await response.arrayBuffer())
    }))
    const bytes = new Uint8Array(await new Blob([String(s), ...pieces]).arrayBuffer())
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('')
}
const isCurrent = book => book.k && book.kv === `${book.s}:${book.m}`
const keyOf = book => isCurrent(book) ? book.k : null

class Cloud extends EventTarget {
    drive = null
    busy = false
    error = null
    #soon
    #due = 0
    #running = null
    #seen = -1
    #last = 0
    async init() {
        this.drive = new GoogleDrive(await platform.load('cloud.json').catch(() => null), account => platform.save('cloud.json', account), store.settings.cloud.hosts)
    }
    #emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })) }
    get settings() { return store.settings.cloud }
    set(patch) { store.set({ cloud: { ...this.settings, ...patch } }); this.error = null; this.#emit('change') }
    get place() {
        const { where, folder } = this.settings
        if (where === 'folder') return folder && platform.cloudFolder ? folderPlace(folder) : null
        return this.drive?.connected ? this.drive : null
    }
    get ready() { return this.settings.mode !== 'off' && !!this.place }
    get device() {
        if (!this.settings.device) store.set({ cloud: { ...this.settings, device: Math.random().toString(36).slice(2, 8) } })
        return this.settings.device
    }

    // ---- when
    /** After something happened; several things in a row count as one. */
    soon(ms = 4000) {
        if (!this.ready) return
        const due = Date.now() + ms
        // a later wish never puts off an earlier one, or a busy library would wait for ever
        if (this.#due && this.#due <= due) return
        clearTimeout(this.#soon)
        this.#due = due
        this.#soon = setTimeout(() => {
            this.#due = 0
            if (this.busy) this.soon(2000)
            else this.run().catch(() => {})
        }, ms)
    }
    /** When the app comes to the front again. */
    returned() { if (Date.now() - this.#last > 30000) this.soon(500) }
    /** The program closes or goes to the back: what was read last goes out now. */
    async leave() {
        if (!this.ready) return
        await this.#running?.catch(() => {})
        if (store.changes !== this.#seen) await this.run().catch(() => {})
    }

    /** One at a time; asking again meanwhile waits for the one under way. */
    run() { return this.#running ??= this.#work().finally(() => { this.#running = null }) }
    async #work() {
        clearTimeout(this.#soon)
        this.#due = 0
        if (!this.ready) return
        this.busy = true
        this.error = null
        this.#emit('change')
        try {
            await (this.settings.mode === 'sync' ? this.#sync() : this.#backup())
            this.#last = Date.now()
            store.set({ cloud: { ...this.settings, done: this.#last } })
        } catch (error) {
            console.warn('cloud', error)
            this.error = error
            if (error.code === 'expired') this.#emit('expired')
            throw error
        } finally {
            this.busy = false
            this.#emit('change')
        }
    }

    // ---- what
    /** Gives a key to every book there is something to say about, here or in `sizes`. */
    async #keys(sizes) {
        for (const book of store.present) {
            if (isCurrent(book)) continue
            const state = store.states[book.id]
            const matters = state && (state.last || state.cleared || state.marks || state.bookmarks || state.gone) || book.u || book.fav || book.sh || book.own
            if (!matters && !sizes?.has(book.s)) continue
            try { const k = await fingerprint(book); store.update(book.id, { k, kv: `${book.s}:${book.m}` }) } catch { /* gone in the meantime */ }
        }
    }
    #snapshot() { this.#seen = store.changes; return takeSnapshot(store, keyOf) }
    async #sendCovers(snapshot, there) {
        const names = new Set(there.map(file => file.name))
        const byKey = new Map(store.books.filter(book => book.ownCover).map(book => [book.k, book]))
        for (const [key, { cover }] of Object.entries(snapshot.books)) {
            const book = byKey.get(key)
            if (!cover?.file || names.has(cover.file) || !book) continue
            const response = await fetch(platform.coverURL(book.id, book.c))
            if (response.ok) await this.place.write(cover.file, new Uint8Array(await response.arrayBuffer()))
        }
    }
    async #apply(merged, place) {
        const plan = planChanges(store, merged, keyOf, () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6))
        // the book somebody is reading right now does not jump; they are asked
        const open = this.openBook?.()
        const elsewhere = open && plan.states[open]
        if (elsewhere) {
            const { at, f, last } = store.state(open)
            if (elsewhere.at !== at && elsewhere.last > (last ?? 0)) this.#emit('elsewhere', { at: elsewhere.at, f: elsewhere.f })
            Object.assign(elsewhere, { at, f, last })
        }
        store.accept(plan)
        for (const { id, file, time } of plan.covers) {
            try {
                await platform.saveCover(id, await toBase64(new Blob([await place.read(file)])))
                store.update(id, { c: Date.now() % 1e9, ownCover: true, u: { ...store.get(id)?.u, cv: time } })
            } catch (error) { console.warn('cover', error) }
        }
        if (plan.books.length || Object.keys(plan.states).length) this.#emit('changed')
        return plan
    }

    async #sync() {
        const { place } = this, own = `readextra-device-${this.device}.json`
        const there = await place.list()
        const others = []
        for (const { name } of there) {
            if (!/^readextra-device-.*\.json$/.test(name) || name === own) continue
            // a half-written file of another device is read next time
            try { others.push(decode(await place.read(name))) } catch (error) { if (error.code) throw error; console.warn(name, error) }
        }
        await this.#keys(new Set(others.flatMap(({ books }) => Object.values(books ?? {}).map(book => book.size))))
        await this.#apply(mergeAll([this.#snapshot(), ...others]), place)
        const snapshot = this.#snapshot(), now = JSON.stringify(snapshot)
        if (now !== this.#sent || !there.some(file => file.name === own)) {
            await this.#sendCovers(snapshot, there)
            await place.write(own, encode({ app: 'ReadExtra', version: 1, time: Date.now(), system: platform.os, ...snapshot }))
            this.#sent = now
        }
    }
    #sent = ''

    async #backup() {
        const { place } = this
        await this.#keys()
        const snapshot = this.#snapshot(), now = JSON.stringify(snapshot)
        const there = await place.list()
        const own = there.filter(({ name }) => name.startsWith(`readextra-backup-${this.device}-`)).sort((a, b) => a.name < b.name ? 1 : -1)
        const name = `readextra-backup-${this.device}-${day(Date.now())}.json`
        if (now === this.#sent && own.length) return
        // an empty library never takes the place of a full one
        if (!Object.keys(snapshot.books).length && own.length) return
        await this.#sendCovers(snapshot, there)
        const { language, appearance, reader, sort, view } = store.settings
        await place.write(name, encode({ app: 'ReadExtra', version: 1, time: Date.now(), system: platform.os, settings: { language, appearance, reader, sort, view }, ...snapshot }))
        this.#sent = now
        for (const old of own.filter(file => file.name !== name).slice(KEEP - 1)) await place.remove(old.name).catch(() => {})
    }

    /** Newest first: [{ name, time, system }] */
    async backups() {
        return (await this.place.list()).filter(({ name }) => /^readextra-(backup|device)-.*\.json$/.test(name))
            .map(file => ({ ...file, own: file.name.includes(`-${this.device}`), sync: file.name.startsWith('readextra-device-') })).sort((a, b) => b.time - a.time)
    }
    /** Puts a backup back. Returns how many books it touched and a way to undo it. */
    async restore(name) {
        const { place } = this
        const backup = decode(await place.read(name))
        if (backup.app !== 'ReadExtra' || !backup.books) throw new Error('format')
        const before = structuredClone({ books: store.books, states: store.states, shelves: store.shelves, goneShelves: store.goneShelves })
        const newest = asNewest(backup)
        await this.#keys(new Set(Object.values(newest.books).map(book => book.size)))
        await this.#apply(mergeAll([newest]), place)
        if (backup.settings) store.set({ ...backup.settings, reader: { ...store.settings.reader, ...backup.settings.reader } })
        const known = new Set(store.present.map(keyOf))
        return {
            count: Object.keys(newest.books).filter(key => known.has(key)).length, total: Object.keys(newest.books).length,
            undo: () => store.replaceAll(before),
        }
    }
}
export const cloud = new Cloud()
