// Reads titles, authors and covers in the background, one book at a time.
import { openFile, platform } from '../platform/index.js'
import { openBook, readMetadata, readWordAuthor } from '../book/open.js'
import { openPdf } from '../book/pdf.js'
import { parseFileName, withoutSite } from './files.js'

export const INDEX_VERSION = 2
const COVER_WIDTH = 360

export const toBase64 = async blob => {
    const url = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(blob)
    })
    return url.slice(url.indexOf(',') + 1)
}
export const shrinkImage = async blob => {
    let bitmap
    try { bitmap = await createImageBitmap(blob) }
    catch {
        // SVG covers cannot go through createImageBitmap
        const img = new Image()
        const url = URL.createObjectURL(blob)
        try { img.src = url; await img.decode() }
        finally { URL.revokeObjectURL(url) }
        bitmap = img
    }
    try {
        const width = Math.min(COVER_WIDTH, bitmap.width || COVER_WIDTH)
        const height = Math.round((bitmap.height || width * 1.4) * width / (bitmap.width || width))
        if (width < 20 || height < 20) return null
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = Math.min(height, COVER_WIDTH * 3)
        const context = canvas.getContext('2d')
        context.fillStyle = '#fff'
        context.fillRect(0, 0, width, canvas.height)
        context.imageSmoothingQuality = 'high'
        context.drawImage(bitmap, 0, 0, width, height)
        return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82))
    } finally { bitmap.close?.() }
}

const usable = title => title && title.length < 300 && !/\ufffd/.test(title)
    && !/^(unknown|\(?anonymous\)?|\(?unspecified\)?|untitled|未知|無題|无题|\d{1,4}|[0-9a-f]{16,}|cover|.*\.(docx?|indd|pdf|tex|html?|pmd|qxd))$/i.test(title)
    && !/^(microsoft (word|powerpoint)|powerpoint)/i.test(title)

const read = async book => {
    const fromName = parseFileName(book.p)
    if (book.f === 'TXT') return { ...fromName, cover: null }
    const file = await openFile(book.p, book.s)
    // the title in it is mostly that of the first document it was once made from
    if (book.f === 'WORD') return { title: fromName.title, author: fromName.author || await readWordAuthor(file), cover: null }
    if (book.f === 'PDF') {
        const { doc, close } = await openPdf(file)
        try {
            const page = await doc.getPage(1)
            const size = page.getViewport({ scale: 1 })
            const viewport = page.getViewport({ scale: COVER_WIDTH / size.width })
            const canvas = document.createElement('canvas')
            canvas.width = COVER_WIDTH
            canvas.height = Math.min(1200, Math.ceil(viewport.height))
            await page.render({ canvas, viewport }).promise
            const { info } = await doc.getMetadata().catch(() => ({}))
            const author = info?.Author?.trim()
            return {
                // PDF titles are often left over from the word processor; the file name is what people know
                title: fromName.title, author: fromName.author || (usable(author) && author.length < 60 ? author : ''),
                cover: await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82)),
            }
        } finally { close() }
    }
    const opened = await openBook(file, book.p)
    try {
        const { title, author } = readMetadata(opened)
        const cover = await Promise.resolve(opened.getCover?.()).catch(() => null)
        return {
            title: book.f !== 'CBZ' && usable(title) ? withoutSite(title) || title : fromName.title,
            author: usable(author) ? author : fromName.author,
            cover: cover ? await shrinkImage(cover).catch(() => null) : null,
        }
    } finally { opened.destroy?.() }
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

export class Indexer {
    #running = false
    #urgent = []
    constructor(library, isBusy) {
        this.library = library
        this.isBusy = isBusy
    }
    /** Books on screen go first. */
    prioritise(ids) { this.#urgent = ids }
    #next() {
        const waiting = b => b.iv !== INDEX_VERSION && !b.away
        for (const id of this.#urgent) {
            const book = this.library.get(id)
            if (book && waiting(book)) return book
        }
        return this.library.books.find(waiting)
    }
    async start() {
        if (this.#running) return
        this.#running = true
        try {
            for (let book = this.#next(); book; book = this.#next()) {
                while (this.isBusy()) await pause(1500)
                let result
                try {
                    result = await Promise.race([read(book), pause(30000).then(() => { throw new Error('timeout') })])
                } catch (error) {
                    console.warn(book.p, error)
                    result = { ...parseFileName(book.p), cover: null }
                }
                const current = this.library.get(book.id)
                if (!current || current.p !== book.p || current.s !== book.s || current.m !== book.m) continue
                // a cover, title or author chosen by hand stays as it is
                const { own, ownCover, c } = this.library.get(book.id)
                let cover = ownCover ? c : 0
                if (result.cover && !ownCover) {
                    await platform.saveCover(book.id, await toBase64(result.cover))
                    cover = Date.now() % 1e9
                }
                const names = own ? {} : { t: result.title, a: result.author }
                this.library.update(book.id, { ...names, c: cover, iv: INDEX_VERSION })
                await pause(platform.kind === 'android' ? 15 : 0)
            }
        } finally { this.#running = false }
    }
}
