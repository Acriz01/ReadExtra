// Turns "what is in the folders now" into the new library. Pure, so that the
// rules people rely on can be tested:
//  - a new file simply appears
//  - a file that is gone disappears, together with its progress and notes
//  - a file that was renamed or moved keeps its progress
//  - a folder that cannot be read right now (unplugged disk, missing
//    permission) never costs anybody their progress; its books are only hidden
import { EXTENSIONS, FORMATS, baseName, extOf, isInside, parseFileName } from './files.js'

const known = new Set(EXTENSIONS)
let counter = 0
const newId = () => Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 6)

const rootOf = (path, roots) => roots
    .filter(root => isInside(path, root.path))
    .sort((a, b) => b.path.length - a.path.length)[0]

/**
 * The books of one folder that are certainly new, to be shown while the other
 * folders are still being read. Files that may have been moved here from
 * somewhere else are left to mergeScan, which knows about all folders.
 */
export const newBooks = (books, files, now = Date.now()) => {
    const paths = new Set(books.map(book => book.p)), sizes = new Set(books.map(book => book.s))
    return files.filter(file => known.has(extOf(file.p)) && file.s > 0 && !paths.has(file.p) && !sizes.has(file.s)).map((file, i) => makeBook(file, now - i))
}
const makeBook = (file, added) => {
    const { title, author } = parseFileName(file.p)
    return { id: newId(), p: file.p, s: file.s, m: file.m, f: FORMATS[extOf(file.p)], t: title, a: author, added, iv: 0 }
}

export const mergeScan = (books, scan, now = Date.now()) => {
    const files = new Map()
    for (const file of scan.files) if (known.has(extOf(file.p)) && file.s > 0) files.set(file.p, file)

    const kept = [], missing = []
    let changed = false
    for (const book of books) {
        const file = files.get(book.p)
        if (file) {
            files.delete(book.p)
            let next = book
            if (book.away) { next = { ...next }; delete next.away; changed = true }
            // the content was replaced: read the title and cover again
            if (file.s !== book.s || file.m !== book.m) {
                next = { ...next, s: file.s, m: file.m, iv: 0 }
                changed = true
            }
            kept.push(next)
            continue
        }
        const root = rootOf(book.p, scan.roots)
        // A failed subfolder listing or stat is not evidence that the file was deleted.
        if (root && (!root.ok || root.unreadable?.some(path => path === book.p || isInside(book.p, path)))) {
            if (!book.away) changed = true
            kept.push(book.away ? book : { ...book, away: true })
        } else missing.push(book)
    }

    // moved or renamed files
    const removed = []
    const fresh = [...files.values()]
    for (const book of missing) {
        const at = fresh.findIndex(file => file.s === book.s && extOf(file.p) === extOf(book.p)
            && (file.m === book.m || baseName(file.p) === baseName(book.p)))
        if (at < 0) { removed.push(book); continue }
        const [file] = fresh.splice(at, 1)
        const renamed = baseName(file.p) !== baseName(book.p)
        const next = { ...book, p: file.p, s: file.s, m: file.m, ...(renamed ? { iv: 0 } : {}) }
        delete next.away
        kept.push(next)
        changed = true
    }

    const added = fresh.map((file, i) => makeBook(file, now - i))
    return {
        books: [...added, ...kept], added, removed,
        changed: changed || added.length > 0 || removed.length > 0,
    }
}
