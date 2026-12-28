// The library and everything the app remembers. Kept in three small files:
// settings, the list of books, and per-book reading state.
import { platform } from './platform/index.js'
import { mergeScan, newBooks } from './library/merge.js'
import { log, seconds } from './log.js'
import { isInside } from './library/files.js'

const phone = platform.kind === 'android'

export const DEFAULTS = {
    language: 'auto', appearance: 'auto', style: 'glass', deleteFiles: false, view: phone ? 'list' : 'grid', sort: 'added',
    reader: {
        fontSize: phone ? 19 : 20, lineHeight: 1.8, margin: 'normal', font: 'book', theme: 'white',
        pages: 'auto', pdfPages: 'auto', convert: 'none', lines: 'book',
        // how one gets on: page by page, or scrolling in one direction or the other
        flow: 'turn', pdfFlow: 'turn', turnEffect: false, pdfColours: 'auto',
        ownPaper: '#e8e0f0', ink: 'auto', ownInk: '#1f3f6e',
    },
    orientation: 'auto', speech: { rate: 1, voice: '' }, plugins: {},
    translate: { to: 'auto', service: 'local' }, cloud: { mode: 'off' },
    // keys of one's own for turning pages, as KeyboardEvent.code
    turnKeys: { prev: '', next: '' },
}

class Store extends EventTarget {
    settings = structuredClone(DEFAULTS)
    folders = []
    shelves = []
    goneShelves = {}
    books = []
    states = {}
    #byId = new Map()
    #dirty = new Set()
    #timer
    #waiting = 0
    #scanning = null
    #again = false
    /** Grows with every change to books and what is remembered about them. */
    changes = 0

    async init() {
        const [settings, library, states] = await Promise.all(['settings.json', 'library.json', 'states.json'].map(platform.load))
        if (settings) this.settings = {
            ...this.settings, ...settings,
            reader: { ...DEFAULTS.reader, ...settings.reader }, speech: { ...DEFAULTS.speech, ...settings.speech },
            translate: { ...DEFAULTS.translate, ...settings.translate }, cloud: { ...DEFAULTS.cloud, ...settings.cloud },
            turnKeys: { ...DEFAULTS.turnKeys, ...settings.turnKeys },
        }
        // scrolling used to be one of the ways to lay out pages
        const { reader } = this.settings
        for (const [pages, flow] of [['pages', 'flow'], ['pdfPages', 'pdfFlow']]) if (reader[pages] === 'scroll') Object.assign(reader, { [pages]: 'auto', [flow]: 'vertical' })
        if (library) Object.assign(this, { folders: library.folders ?? [], shelves: library.shelves ?? [], books: library.books ?? [], goneShelves: library.goneShelves ?? {} })
        this.states = states ?? {}
        this.#index()
        addEventListener('beforeunload', () => this.flush())
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.flush() })
    }
    #index() { this.#byId = new Map(this.books.map(book => [book.id, book])) }
    #emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })) }

    // ---- saving
    #save(what, soon = 500) {
        this.#dirty.add(what)
        if (what !== 'settings') this.changes++
        clearTimeout(this.#timer)
        // changes that never stop, as with thousands of new books, must be saved as well
        this.#waiting ||= Date.now()
        this.#timer = setTimeout(() => this.flush(), Math.min(soon, Math.max(0, this.#waiting + 20000 - Date.now())))
    }
    flush() {
        clearTimeout(this.#timer)
        this.#waiting = 0
        const { folders, shelves, books, goneShelves } = this
        for (const what of this.#dirty) platform.save(`${what}.json`, {
            settings: this.settings, library: { version: 1, folders, shelves, books, goneShelves }, states: this.states,
        }[what])
        this.#dirty.clear()
    }
    set(patch) {
        Object.assign(this.settings, patch)
        this.#save('settings')
        this.#emit('settings', patch)
    }
    setReader(patch) {
        Object.assign(this.settings.reader, patch)
        this.#save('settings')
    }

    // ---- folders
    /** Every book whose file can be reached; the backup needs these, hidden or not. */
    get present() { return this.books.filter(book => !book.away) }
    /** What the lists show: nothing from folders that are switched off. */
    get visible() { const { present } = this; return this.hidden.length ? present.filter(book => !this.isHidden(book.p)) : present }
    get hidden() { return (this.settings.hiddenFolders ?? []).filter(path => this.folders.includes(path)) }
    get shownFolders() { const { hidden } = this; return this.folders.filter(path => !hidden.includes(path)) }
    /** With a folder inside another one, the inner one decides. */
    isHidden(path) {
        let own = ''
        for (const folder of this.folders) if (folder.length > own.length && (folder === path || isInside(path, folder))) own = folder
        return !!own && (this.settings.hiddenFolders ?? []).includes(own)
    }
    hideFolder(path, hide) {
        const others = this.hidden.filter(folder => folder !== path)
        this.set({ hiddenFolders: hide ? [...others, path] : others })
        this.flush()
        this.#emit('books')
    }
    get(id) { return this.#byId.get(id) }
    byPath(path) { return this.books.find(book => book.p === path) }
    async addFolders(paths) {
        const fresh = [...new Set(paths)].filter(path => path && !this.folders.includes(path))
        if (!fresh.length) return null
        this.folders.push(...fresh)
        this.#save('library')
        platform.watch(this.folders)
        // the folder is there at once, its books follow
        for (const path of fresh) this.reading.add(path)
        this.#first = [...fresh, ...this.#first]
        const done = this.refresh(true)
        this.#emit('books')
        await done
        return { added: this.books.filter(book => fresh.some(path => isInside(book.p, path))).length }
    }
    /** Takes a folder off the list; the files stay untouched. Returns an undo function. */
    removeFolder(path) {
        const index = this.folders.indexOf(path)
        if (index < 0) return () => {}
        const hidden = this.hidden.includes(path)
        this.folders = this.folders.filter(folder => folder !== path)
        const gone = this.books.filter(book => !this.folders.some(folder => isInside(book.p, folder)))
        const states = new Map(gone.map(({ id }) => [id, this.states[id]]))
        this.set({ hiddenFolders: this.hidden })
        // An empty or overlapping folder changes the library even if no book disappeared.
        if (gone.length) this.#drop(gone, false)
        else { this.#save('library'); this.#emit('books') }
        platform.watch(this.folders)
        return () => {
            if (this.folders.includes(path)) return
            // Undo only this removal, keeping intervening scans, edits and reading progress.
            this.folders.splice(index, 0, path)
            if (hidden) this.set({ hiddenFolders: [...this.hidden, path] })
            const existing = new Set(this.books.map(book => book.p))
            for (const book of gone) if (!existing.has(book.p) && !this.get(book.id)) {
                this.books.push(book)
                if (states.get(book.id)) this.states[book.id] = states.get(book.id)
            }
            this.#index()
            this.#save('library')
            this.#save('states')
            platform.watch(this.folders)
            this.#emit('books')
        }
    }
    /** Forgets what was kept about a book besides the list itself. */
    #forget(id) {
        if (this.states[id]?.tr) platform.remove(`tr-${id}.json`)
        delete this.states[id]
    }
    #drop(books, covers = true) {
        if (!books.length) return
        const ids = new Set(books.map(book => book.id))
        this.books = this.books.filter(book => !ids.has(book.id))
        for (const id of ids) covers ? this.#forget(id) : delete this.states[id]
        this.#index()
        if (covers) platform.deleteCovers([...ids])
        this.#save('library')
        this.#save('states')
        this.#emit('books')
    }

    /** Deletes the files themselves, after the shell has made sure that this is allowed. */
    async deleteFiles(ids, forever = false) {
        const books = ids.map(id => this.get(id)).filter(Boolean)
        this.flush()
        const { deleted, failed } = await platform.deleteFiles(books.map(book => book.p), forever)
        const gone = new Set(deleted)
        this.#drop(books.filter(book => gone.has(book.p)))
        return { deleted: deleted.length, failed: failed.map(({ p, reason }) => ({ id: books.find(book => book.p === p)?.id, reason })) }
    }

    /** Folders whose books are not known yet. */
    reading = new Set()
    #first = []
    /** Reads one folder. `answers` keeps them, so that each is read only once. */
    async #read(path, answers) {
        const since = performance.now()
        const { roots: [root], files } = await platform.scan([path])
        answers.set(path, { root, files })
        log(`folder ${path}: ${root.ok ? files.length + ' books' : 'cannot be read'}, ${seconds(since)}`)
        this.reading.delete(path)
        if (!root.ok || !this.folders.includes(path)) return
        const fresh = newBooks(this.books, files)
        if (!fresh.length) return 0
        this.books = [...fresh, ...this.books]
        this.#index()
        this.#save('library')
        // what arrives in a hidden folder is not announced
        return fresh.filter(book => !this.isHidden(book.p)).length
    }
    /**
     * Brings the library in line with the folders. Never asks anything. Folders
     * are read one after the other, and new books show up after each of them.
     * `joined` means that a folder was added, which a running scan takes along.
     */
    async refresh(joined) {
        if (this.#scanning) { if (!joined) this.#again = true; return this.#scanning }
        const work = async () => {
            let total = { added: 0, removed: 0 }
            do {
                this.#again = false
                const answers = new Map()
                for (;;) {
                    const path = [...this.#first, ...this.folders].find(folder => !answers.has(folder) && this.folders.includes(folder))
                    if (!path) break
                    this.#first = this.#first.filter(folder => folder !== path)
                    const fresh = await this.#read(path, answers)
                    total.added += fresh ?? 0
                    this.#emit('books')
                }
                const list = this.folders.map(folder => answers.get(folder)).filter(Boolean)
                const scan = { roots: list.map(({ root }) => root), files: list.flatMap(({ files }) => files) }
                // permission taken away looks like empty folders on Android
                if (!platform.hasAccess()) for (const root of scan.roots) root.ok = false
                const { books, added, removed, changed } = mergeScan(this.books, scan)
                // Report failed subpaths only if they actually hid a known book.
                const away = books.filter(book => book.away)
                this.unreachable = scan.roots.flatMap(root => root.ok
                    ? (root.unreadable ?? []).filter(path => away.some(book => book.p === path || isInside(book.p, path)))
                    : [root.path])
                if (changed) {
                    this.books = books
                    for (const { id } of removed) this.#forget(id)
                    if (removed.length) { platform.deleteCovers(removed.map(b => b.id)); this.#save('states') }
                    this.#index()
                    this.#save('library')
                }
                this.#emit('books')
                const shown = list => list.filter(book => !this.isHidden(book.p)).length
                total = { added: total.added + shown(added), removed: total.removed + shown(removed) }
            } while (this.#again)
            return total
        }
        this.#scanning = work().finally(() => { this.#scanning = null; this.reading.clear(); this.#emit('scan', false) })
        this.#emit('scan', true)
        return this.#scanning
    }
    get scanning() { return !!this.#scanning }

    // ---- books
    update(id, patch) {
        const old = this.#byId.get(id)
        if (!old) return
        const book = { ...old, ...patch }
        this.books[this.books.indexOf(old)] = book
        this.#byId.set(id, book)
        this.#save('library', 2000)
        this.#emit('book', book)
    }
    // `u` notes when something was changed by hand, so that two devices can agree
    #touch(id, what) { return { u: { ...this.get(id)?.u, [what]: Date.now() } } }
    setFavourite(ids, on) { for (const id of ids) this.update(id, { fav: on || undefined, ...this.#touch(id, 'fav') }); this.#emit('books') }
    /** Title, author and cover as the reader wants them. The file is never touched. */
    edit(id, { title, author, cover }) {
        const book = this.get(id)
        this.update(id, {
            ...(title !== undefined && (title !== book.t || author !== book.a) && { t: title, a: author, own: true, ...this.#touch(id, 'ed') }),
        })
        if (cover) this.update(id, { c: cover, ownCover: true, ...this.#touch(id, 'cv') })
        this.#emit('books')
    }
    /** Back to what the file says about itself; the indexer reads it again. */
    unedit(id) {
        const now = Date.now()
        this.update(id, { own: undefined, ownCover: undefined, iv: 0, u: { ...this.get(id)?.u, ed: now, cv: now } })
        this.#emit('books')
    }

    // ---- shelves people make themselves
    addShelf(name, colour) {
        const shelf = { id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: name.trim(), ...(colour && { c: colour }), u: Date.now() }
        this.shelves.push(shelf)
        this.#save('library')
        this.#emit('books')
        return shelf
    }
    /** '#rrggbb', or nothing for a label without a colour. */
    colourShelf(id, colour) {
        const shelf = this.shelves.find(s => s.id === id)
        if (!shelf) return
        if (colour) shelf.c = colour
        else delete shelf.c
        shelf.u = Date.now()
        this.#save('library')
        this.#emit('books')
    }
    renameShelf(id, name) {
        const shelf = this.shelves.find(s => s.id === id)
        if (shelf && name.trim() && name.trim() !== shelf.name) {
            this.goneShelves = { ...this.goneShelves, [shelf.name]: Date.now() }
            Object.assign(shelf, { name: name.trim(), u: Date.now() })
            for (const book of this.books) if (book.sh?.includes(id)) this.update(book.id, this.#touch(book.id, 'sh'))
        }
        this.#save('library')
        this.#emit('books')
    }
    removeShelf(id) {
        const shelves = [...this.shelves]
        const gone = this.shelves.find(shelf => shelf.id === id)
        if (gone) this.goneShelves = { ...this.goneShelves, [gone.name]: Date.now() }
        const members = this.books.filter(book => book.sh?.includes(id)).map(book => book.id)
        this.shelves = this.shelves.filter(shelf => shelf.id !== id)
        this.setShelf(members, id, false)
        this.#save('library')
        return () => { gone.u = Date.now(); this.shelves = shelves; this.setShelf(members, id, true) }
    }
    setShelf(bookIds, shelfId, on) {
        for (const id of bookIds) {
            const shelves = new Set(this.get(id)?.sh)
            on ? shelves.add(shelfId) : shelves.delete(shelfId)
            this.update(id, { sh: shelves.size ? [...shelves] : undefined, ...this.#touch(id, 'sh') })
        }
        this.#emit('books')
    }

    // ---- reading state
    state(id) { return this.states[id] ?? {} }
    setState(id, patch) {
        this.states[id] = { ...this.states[id], ...patch }
        this.#save('states', 800)
    }
    /** Takes a bookmark or highlight away and notes it, or another device would bring it back. */
    dropNote(id, kind, at) {
        const state = this.state(id)
        this.setState(id, { [kind]: (state[kind] ?? []).filter(item => item.at !== at), gone: { ...state.gone, [`${kind}:${at}`]: Date.now() } })
    }
    /** Several books and their notes at once, as they come from another device. */
    accept({ books = [], states = {}, shelves }) {
        if (shelves) Object.assign(this, shelves)
        for (const { id, ...patch } of books) this.update(id, patch)
        for (const [id, state] of Object.entries(states)) this.states[id] = state
        this.#save('library')
        this.#save('states')
        this.#emit('books')
    }
    replaceAll(before) {
        Object.assign(this, before)
        this.#index()
        this.#save('library')
        this.#save('states')
        this.#emit('books')
    }
    clearProgress(id) {
        const { at, f, last, ...rest } = this.state(id)
        this.states[id] = { ...rest, cleared: Date.now() }
        this.#save('states')
        this.#emit('books')
    }
}

export const store = new Store()
