// What a device remembers about its books, in a form another device can use,
// and the rules for bringing two of them together. Pure, so it can be tested.
//  - the newer one wins, item by item
//  - bookmarks and highlights of both are kept, unless somebody removed them
//  - a book that is missing on one device never affects another one
const newer = (a, b) => !a ? b : !b ? a : (b.time ?? 0) > (a.time ?? 0) ? b : a

const mergeNotes = (a = [], b = [], gone, kind) => {
    const notes = new Map()
    for (const note of [...a, ...b]) {
        const old = notes.get(note.at)
        if (!old || (note.time ?? 0) > (old.time ?? 0)) notes.set(note.at, note)
    }
    return [...notes.values()].filter(note => !((gone[`${kind}:${note.at}`] ?? 0) >= (note.time ?? 0))).sort((x, y) => (x.f ?? 0) - (y.f ?? 0) || (x.time ?? 0) - (y.time ?? 0))
}
const latest = (a = {}, b = {}) => {
    const out = { ...a }
    for (const [key, time] of Object.entries(b)) if (!(out[key] > time)) out[key] = time
    return out
}

/** { size, name, read, fav, shelves, edit, cover, marks, bookmarks, gone } */
export const mergeBook = (a, b) => {
    if (!a || !b) return a ?? b
    const gone = latest(a.gone, b.gone)
    const out = { ...a, ...b, gone }
    for (const part of ['read', 'fav', 'shelves', 'edit', 'cover']) out[part] = newer(a[part], b[part])
    for (const kind of ['marks', 'bookmarks']) out[kind] = mergeNotes(a[kind], b[kind], gone, kind)
    return out
}
/** Shelves by name: { name: { time, gone, c: colour } } */
export const mergeShelves = (a = {}, b = {}) => {
    const out = { ...a }
    for (const [name, shelf] of Object.entries(b)) out[name] = newer(out[name], shelf)
    return out
}
export const mergeAll = snapshots => {
    const books = {}
    let shelves = {}
    for (const snapshot of snapshots) {
        for (const [key, book] of Object.entries(snapshot.books ?? {})) books[key] = mergeBook(books[key], book)
        shelves = mergeShelves(shelves, snapshot.shelves)
    }
    return { books, shelves }
}

/** The part of one library worth keeping elsewhere. `keyOf` gives a book's fingerprint. */
export const takeSnapshot = ({ books, states, shelves, goneShelves = {} }, keyOf) => {
    const names = new Map(shelves.map(shelf => [shelf.id, shelf.name]))
    const out = { books: {}, shelves: {} }
    for (const [name, time] of Object.entries(goneShelves)) out.shelves[name] = { time, gone: true }
    for (const { name, c, u = 1 } of shelves) out.shelves[name] = newer(out.shelves[name], { time: u, ...(c && { c }) })
    for (const book of books) {
        const key = keyOf(book)
        if (!key) continue
        const { at, f, n, last, cleared, marks, bookmarks, gone } = states[book.id] ?? {}
        const { u = {} } = book
        const entry = { size: book.s, name: book.p.slice(Math.max(book.p.lastIndexOf('/'), book.p.lastIndexOf('\\')) + 1) }
        if (last) entry.read = { at, f, ...(n && { n }), time: last }
        if (cleared && !(last > cleared)) entry.read = { cleared: true, time: cleared }
        if (book.fav || u.fav) entry.fav = { on: !!book.fav, time: u.fav ?? 1 }
        if (book.sh?.length || u.sh) entry.shelves = { names: (book.sh ?? []).map(id => names.get(id)).filter(Boolean), time: u.sh ?? 1 }
        if (book.own || u.ed) entry.edit = { ...(book.own && { title: book.t, author: book.a }), time: u.ed ?? 1 }
        if (book.ownCover || u.cv) entry.cover = { ...(book.ownCover && { file: `readextra-cover-${key}-${(u.cv ?? 1).toString(36)}.jpg` }), time: u.cv ?? 1 }
        if (marks?.length) entry.marks = marks
        if (bookmarks?.length) entry.bookmarks = bookmarks
        if (gone && Object.keys(gone).length) entry.gone = gone
        if (Object.keys(entry).length > 2) out.books[key] = mergeBook(out.books[key], entry)
    }
    return out
}

/**
 * What has to change here to match `merged`. Returns patches for books and
 * states, the new shelves, and the covers still to be fetched.
 */
export const planChanges = ({ books, states, shelves, goneShelves = {} }, merged, keyOf, newId) => {
    const list = shelves.map(shelf => ({ ...shelf })), gone = { ...goneShelves }
    const idOf = name => {
        let shelf = list.find(s => s.name === name)
        const { time = 1, c } = merged.shelves[name] ?? {}
        if (!shelf) list.push(shelf = { id: newId(), name, ...(c && { c }), u: time })
        else if (time > (shelf.u ?? 1)) {
            shelf.u = time
            if (c) shelf.c = c
            else delete shelf.c
        }
        return shelf.id
    }
    for (const [name, shelf] of Object.entries(merged.shelves)) {
        if (!shelf.gone) { idOf(name); continue }
        gone[name] = Math.max(gone[name] ?? 0, shelf.time)
        const at = list.findIndex(s => s.name === name && (s.u ?? 1) <= shelf.time)
        if (at >= 0) list.splice(at, 1)
    }
    const alive = new Set(list.map(shelf => shelf.id))
    const plan = { books: [], states: {}, covers: [], shelves: { shelves: list, goneShelves: gone } }
    for (const book of books) {
        const entry = merged.books[keyOf(book)]
        const patch = {}, u = { ...book.u }
        if (!entry) {
            if (book.sh?.some(id => !alive.has(id))) plan.books.push({ id: book.id, sh: book.sh.filter(id => alive.has(id)) })
            continue
        }
        const { read, fav, shelves: on, edit, cover } = entry
        if (fav && fav.time > (u.fav ?? 0) && fav.on !== !!book.fav) Object.assign(patch, { fav: fav.on || undefined })
        if (fav) u.fav = Math.max(fav.time, u.fav ?? 0)
        const wanted = on && on.time >= (u.sh ?? 0) ? on.names.filter(name => !merged.shelves[name]?.gone).map(idOf) : (book.sh ?? []).filter(id => alive.has(id))
        if ([...wanted].sort().join() !== [...(book.sh ?? [])].sort().join()) patch.sh = wanted.length ? wanted : undefined
        if (on) u.sh = Math.max(on.time, u.sh ?? 0)
        if (edit && edit.time > (u.ed ?? 0)) {
            Object.assign(patch, edit.title ? { t: edit.title, a: edit.author, own: true } : { own: undefined, iv: 0 })
            u.ed = edit.time
        }
        if (cover && cover.time > (u.cv ?? 0)) {
            if (cover.file) plan.covers.push({ id: book.id, file: cover.file, time: cover.time })
            else { Object.assign(patch, { ownCover: undefined, iv: 0 }); u.cv = cover.time }
        }
        if (Object.keys(patch).length) plan.books.push({ id: book.id, ...patch, u })

        const state = states[book.id] ?? {}
        const next = { ...state, marks: entry.marks ?? [], bookmarks: entry.bookmarks ?? [], gone: entry.gone }
        if (read && read.time > Math.max(state.last ?? 0, state.cleared ?? 0)) {
            if (read.cleared) { delete next.at; delete next.f; delete next.last; next.cleared = read.time }
            else { Object.assign(next, { at: read.at, f: read.f, last: read.time }); delete next.cleared; read.n ? next.n = read.n : delete next.n }
        }
        for (const kind of ['marks', 'bookmarks']) if (!next[kind].length) delete next[kind]
        if (!next.gone || !Object.keys(next.gone).length) delete next.gone
        if (JSON.stringify(sorted(next)) !== JSON.stringify(sorted(state))) plan.states[book.id] = next
    }
    return plan
}
const sorted = value => Array.isArray(value) ? value.map(sorted) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value

/** Puts a backup on top of everything: from now on it is the newest there is. */
export const asNewest = (snapshot, now = Date.now()) => ({
    shelves: Object.fromEntries(Object.entries(snapshot.shelves ?? {}).map(([name, shelf]) => [name, { ...shelf, time: now }])),
    books: Object.fromEntries(Object.entries(snapshot.books ?? {}).map(([key, book]) => {
        const out = { ...book, gone: {} }
        for (const part of ['read', 'fav', 'shelves', 'edit', 'cover']) if (out[part]) out[part] = { ...out[part], time: now }
        // newer than any note that says they were removed
        for (const kind of ['marks', 'bookmarks']) if (out[kind]) out[kind] = out[kind].map(note => ({ ...note, time: now }))
        return [key, out]
    })),
})
