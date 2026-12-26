import { queryTerms, squash } from '../text/normalize.js'
import { baseName, dirName, isInside, stem } from './files.js'

/** Build the folder list only when the picker opens. Include intermediate folders,
 * but never walk above a visible root, even on a drive or a mounted volume. */
export const searchFolders = (books, roots, locale) => {
    const paths = new Set(roots)
    const seen = new Set(roots.map(root => root.replace(/[\\/]+$/, '')))
    for (const book of books) {
        let dir = dirName(book.p)
        while (dir && !seen.has(dir)) {
            seen.add(dir)
            paths.add(dir)
            dir = dirName(dir)
        }
    }
    return [...paths].sort(new Intl.Collator(locale, { numeric: true }).compare)
}

/** Restrict the input before ranking so a match outside the scope cannot
 * suppress the loose fallback inside it. */
export const filterBooks = (books, { folder, format }) => {
    if (!folder && !format) return books
    return books.filter(book => (!format || book.f === format) && (!folder || isInside(book.p, folder)))
}

const cache = new WeakMap()
const keysOf = book => {
    let keys = cache.get(book)
    if (!keys) {
        const title = squash(book.t), author = squash(book.a), file = squash(stem(book.p))
        const folder = squash(baseName(dirName(book.p)))
        keys = { title, author, file, folder }
        cache.set(book, keys)
    }
    return keys
}

/** Do the characters of `needle` occur in `text` in this order? Returns the span, or 0. */
const looseSpan = (text, needle) => {
    let best = 0
    for (let start = text.indexOf(needle[0]); start >= 0; start = text.indexOf(needle[0], start + 1)) {
        let at = start
        let i = 1
        for (; i < needle.length; i++) {
            at = text.indexOf(needle[i], at + 1)
            if (at < 0) break
        }
        if (i < needle.length) break
        const span = at - start + 1
        if (!best || span < best) best = span
    }
    return best
}

const termScore = (keys, term) => {
    if (keys.title === term) return 100
    if (keys.title.startsWith(term)) return 80
    if (keys.title.includes(term)) return 60
    if (keys.author === term) return 55
    if (keys.author.includes(term)) return 45
    if (keys.file.includes(term)) return 40
    if (keys.folder.includes(term)) return 20
    return 0
}

/**
 * Find books by any part of the title, author, file name or folder. Several
 * words may come in any order. When nothing matches, letters may be skipped,
 * so 「三演」 still finds 「三國演義」.
 */
export const searchBooks = (books, query) => {
    const terms = queryTerms(query)
    if (!terms.length) return books
    const results = []
    for (const book of books) {
        const keys = keysOf(book)
        let total = 0
        for (const term of terms) {
            const score = termScore(keys, term)
            if (!score) { total = 0; break }
            total += score
        }
        if (total) results.push({ book, score: total / terms.length - Math.min(keys.title.length, 60) / 100 })
    }
    if (!results.length) {
        const needle = terms.join('')
        if (needle.length >= 2) for (const book of books) {
            const keys = keysOf(book)
            const span = looseSpan(keys.title, needle) || looseSpan(keys.file, needle)
            if (span && span <= needle.length * 5) results.push({ book, score: needle.length / span })
        }
    }
    return results.sort((a, b) => b.score - a.score).map(result => result.book)
}
